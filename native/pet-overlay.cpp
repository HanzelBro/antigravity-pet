#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0600
#endif

#include <windows.h>
#include <windowsx.h>
#include <objidl.h>
#include <gdiplus.h>
#include <shellapi.h>
#include <winhttp.h>
#include <mmsystem.h>

#include <algorithm>
#include <cctype>
#include <climits>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <string>
#include <vector>

// ---------------- Minimal UTF-8 JSON Parser ----------------

struct JsonVal {
    enum Type { JNull, JBool, JNum, JStr, JArr, JObj };
    Type type = JNull;
    bool bval = false;
    double nval = 0.0;
    std::string sval;
    std::vector<JsonVal> arr;
    std::map<std::string, JsonVal> obj;

    const JsonVal* get(const std::string& k) const {
        if (type != JObj) return nullptr;
        auto it = obj.find(k);
        return (it == obj.end()) ? nullptr : &it->second;
    }

    std::string str(const std::string& def = "") const {
        return (type == JStr) ? sval : def;
    }

    double num(double def = 0.0) const {
        return (type == JNum) ? nval : def;
    }

    bool boolean(bool def = false) const {
        return (type == JBool) ? bval : def;
    }
};

class JsonParser {
    const std::string& s_;
    size_t i_ = 0;

    void skipWs() {
        while (i_ < s_.size() && (s_[i_] == ' ' || s_[i_] == '\t' || s_[i_] == '\n' || s_[i_] == '\r')) {
            ++i_;
        }
    }

    static void appendUtf8(std::string& out, uint32_t cp) {
        if (cp <= 0x7F) {
            out.push_back(static_cast<char>(cp));
        } else if (cp <= 0x7FF) {
            out.push_back(static_cast<char>(0xC0 | ((cp >> 6) & 0x1F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else if (cp <= 0xFFFF) {
            out.push_back(static_cast<char>(0xE0 | ((cp >> 12) & 0x0F)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else {
            out.push_back(static_cast<char>(0xF0 | ((cp >> 18) & 0x07)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        }
    }

    bool parseHex4(uint32_t& out) {
        if (i_ + 4 > s_.size()) return false;
        out = 0;
        for (int k = 0; k < 4; ++k) {
            char c = s_[i_++];
            out <<= 4;
            if (c >= '0' && c <= '9') out |= (c - '0');
            else if (c >= 'a' && c <= 'f') out |= (10 + c - 'a');
            else if (c >= 'A' && c <= 'F') out |= (10 + c - 'A');
            else return false;
        }
        return true;
    }

    bool parseString(std::string& out) {
        if (i_ >= s_.size() || s_[i_] != '"') return false;
        ++i_;
        out.clear();
        while (i_ < s_.size()) {
            char c = s_[i_++];
            if (c == '"') return true;
            if (c == '\\') {
                if (i_ >= s_.size()) return false;
                char esc = s_[i_++];
                switch (esc) {
                    case '"': out.push_back('"'); break;
                    case '\\': out.push_back('\\'); break;
                    case '/': out.push_back('/'); break;
                    case 'b': out.push_back('\b'); break;
                    case 'f': out.push_back('\f'); break;
                    case 'n': out.push_back('\n'); break;
                    case 'r': out.push_back('\r'); break;
                    case 't': out.push_back('\t'); break;
                    case 'u': {
                        uint32_t cp = 0;
                        if (!parseHex4(cp)) return false;
                        if (cp >= 0xD800 && cp <= 0xDBFF && i_ + 2 <= s_.size() && s_[i_] == '\\' && s_[i_ + 1] == 'u') {
                            size_t saved = i_;
                            i_ += 2;
                            uint32_t low = 0;
                            if (parseHex4(low) && low >= 0xDC00 && low <= 0xDFFF) {
                                cp = 0x10000 + (((cp - 0xD800) << 10) | (low - 0xDC00));
                            } else {
                                i_ = saved;
                            }
                        }
                        appendUtf8(out, cp);
                        break;
                    }
                    default: out.push_back(esc); break;
                }
            } else {
                out.push_back(c);
            }
        }
        return false;
    }

public:
    explicit JsonParser(const std::string& s) : s_(s) {}

    bool parse(JsonVal& out) {
        skipWs();
        if (i_ >= s_.size()) return false;
        char c = s_[i_];
        if (c == 'n' && s_.compare(i_, 4, "null") == 0) {
            i_ += 4;
            out = JsonVal{};
            return true;
        }
        if (c == 't' && s_.compare(i_, 4, "true") == 0) {
            i_ += 4;
            out = JsonVal{};
            out.type = JsonVal::JBool;
            out.bval = true;
            return true;
        }
        if (c == 'f' && s_.compare(i_, 5, "false") == 0) {
            i_ += 5;
            out = JsonVal{};
            out.type = JsonVal::JBool;
            out.bval = false;
            return true;
        }
        if (c == '"') {
            out = JsonVal{};
            out.type = JsonVal::JStr;
            return parseString(out.sval);
        }
        if (c == '[') {
            ++i_;
            out = JsonVal{};
            out.type = JsonVal::JArr;
            skipWs();
            if (i_ < s_.size() && s_[i_] == ']') { ++i_; return true; }
            while (i_ < s_.size()) {
                JsonVal item;
                if (!parse(item)) return false;
                out.arr.push_back(std::move(item));
                skipWs();
                if (i_ < s_.size() && s_[i_] == ',') { ++i_; continue; }
                if (i_ < s_.size() && s_[i_] == ']') { ++i_; return true; }
                return false;
            }
            return false;
        }
        if (c == '{') {
            ++i_;
            out = JsonVal{};
            out.type = JsonVal::JObj;
            skipWs();
            if (i_ < s_.size() && s_[i_] == '}') { ++i_; return true; }
            while (i_ < s_.size()) {
                skipWs();
                std::string key;
                if (!parseString(key)) return false;
                skipWs();
                if (i_ >= s_.size() || s_[i_] != ':') return false;
                ++i_;
                JsonVal val;
                if (!parse(val)) return false;
                out.obj[std::move(key)] = std::move(val);
                skipWs();
                if (i_ < s_.size() && s_[i_] == ',') { ++i_; continue; }
                if (i_ < s_.size() && s_[i_] == '}') { ++i_; return true; }
                return false;
            }
            return false;
        }
        if (c == '-' || std::isdigit(static_cast<unsigned char>(c))) {
            const char* start = s_.c_str() + i_;
            char* endp = nullptr;
            double v = std::strtod(start, &endp);
            if (endp == start) return false;
            i_ = static_cast<size_t>(endp - s_.c_str());
            out = JsonVal{};
            out.type = JsonVal::JNum;
            out.nval = v;
            return true;
        }
        return false;
    }
};

static bool parseJson(const std::string& raw, JsonVal& out) {
    JsonParser p(raw);
    return p.parse(out);
}

// ---------------- Sprite & App Data ----------------

struct Palette {
    std::string id;
    uint32_t colors[256] = {};
    bool hasColor[256] = {};
};

struct CharacterSprites {
    std::string id;
    std::vector<Palette> palettes;
    std::map<std::string, std::vector<std::vector<std::string>>> states;
};

struct AccessorySprite {
    std::string id;
    uint32_t colors[256] = {};
    bool hasColor[256] = {};
    std::vector<std::string> grid;
};

struct PetVisualState {
    std::string character = "astro";
    std::string palette = "cobalt";
    std::string accessory = "none";
    std::string renderStyle = "smooth";
    float petScale = 1.0f;
    std::string language = "id";
    std::string mood = "idle";
    std::string bubbleText;
    bool taskActive = false;
    std::string lastCompleted;
    bool muted = true;
    int level = 1;
    int offsetX = -18;
    int offsetY = -12;
    std::string overlayDockMode = "docked";
    int sfxSeq = 0;
    std::string sfxType = "none";
    std::string sfxTarget = "none";
};

// ---------------- Globals ----------------

static constexpr int BUBBLE_ZONE_H = 100;
static constexpr UINT WM_STATE_UPDATE = WM_APP + 1;
static constexpr UINT WM_DPICHANGED_MSG = 0x02E0;
static constexpr UINT TIMER_ANIM = 1;
static constexpr UINT TIMER_DOCK = 2;

enum MenuIds {
    CMD_PET = 2001,
    CMD_SNACK,
    CMD_STYLE_SMOOTH,
    CMD_STYLE_PIXEL,
    CMD_SIZE_S,
    CMD_SIZE_M,
    CMD_SIZE_L,
    CMD_SIZE_XL,
    CMD_CHAR_ASTRO,
    CMD_CHAR_CAT,
    CMD_CHAR_SLIME,
    CMD_CHAR_FOX,
    CMD_MUTE_TOGGLE,
    CMD_DOCK_MODE_TOGGLE,
    CMD_RESET_POS,
    CMD_EXIT,
};

static HWND g_hwnd = nullptr;
static CRITICAL_SECTION g_cs;
static HANDLE g_stopEvent = nullptr;
static HANDLE g_sseThread = nullptr;

static int g_port = 48765;
static std::string g_token;
static bool g_standalone = false;
static bool g_cliStandalone = false;
static std::string g_spritesPath;

static std::map<std::string, CharacterSprites> g_chars;
static std::map<std::string, AccessorySprite> g_accessories;
static PetVisualState g_state;
static float g_animTime = 0.0f;
static int g_animFrame = 0;
static int g_lastPlayedSfxSeq = -1;
static bool g_offsetLoaded = false;

static int g_winW = 264;
static int g_winH = 220;
static float g_dpiScale = 1.0f;
static HBITMAP g_dibBmp = nullptr;
static void* g_dibBits = nullptr;
static int g_dibW = 0;
static int g_dibH = 0;

static int g_offsetX = -18;
static int g_offsetY = -12;
static HWND g_lastAgyHwnd = nullptr;
static int g_lastPlacedX = INT_MIN;
static int g_lastPlacedY = INT_MIN;
static bool g_menuOpen = false;
static bool g_hovering = false;
static bool g_trackingMouse = false;

static HWND g_cachedFgHwnd = nullptr;
static DWORD g_cachedFgPid = 0;
static bool g_cachedFgIsAgy = false;
static UINT g_animIntervalMs = 0;
static ULONGLONG g_lastAnimTick = 0;

static bool g_dragging = false;
static bool g_dragMoved = false;
static POINT g_dragStartScreen{};
static POINT g_winStartPos{};
static std::vector<uint8_t> g_activeWav;

static float clampScale(float s) {
    if (s < 0.5f) return 0.5f;
    if (s > 2.0f) return 2.0f;
    return s;
}

static float clampDpiScale(float s) {
    if (s < 0.75f) return 0.75f;
    if (s > 4.0f) return 4.0f;
    return s;
}

static void enableDpiAwareness() {
    HMODULE hUser32 = GetModuleHandleW(L"user32.dll");
    if (!hUser32) return;
    using SetDpiCtxFn = BOOL(WINAPI*)(HANDLE);
    auto pSetCtx = reinterpret_cast<SetDpiCtxFn>(
        reinterpret_cast<void*>(GetProcAddress(hUser32, "SetProcessDpiAwarenessContext")));
    if (pSetCtx && pSetCtx(reinterpret_cast<HANDLE>(static_cast<intptr_t>(-4)))) {
        return;
    }
    using SetDpiAwareFn = BOOL(WINAPI*)();
    auto pSetAware = reinterpret_cast<SetDpiAwareFn>(
        reinterpret_cast<void*>(GetProcAddress(hUser32, "SetProcessDPIAware")));
    if (pSetAware) pSetAware();
}

static float queryWindowDpiScale(HWND hwnd) {
    UINT dpi = 0;
    HWND target = (hwnd && IsWindow(hwnd)) ? hwnd : nullptr;
    if (target) {
        static HMODULE hUser32 = GetModuleHandleW(L"user32.dll");
        using GetDpiForWindowFn = UINT(WINAPI*)(HWND);
        static auto pGetDpi = hUser32
            ? reinterpret_cast<GetDpiForWindowFn>(reinterpret_cast<void*>(GetProcAddress(hUser32, "GetDpiForWindow")))
            : nullptr;
        if (pGetDpi) {
            dpi = pGetDpi(target);
        }
    }
    if (dpi == 0) {
        HDC dc = GetDC(target);
        if (dc) {
            int px = GetDeviceCaps(dc, LOGPIXELSX);
            if (px > 0) dpi = static_cast<UINT>(px);
            ReleaseDC(target, dc);
        }
    }
    if (dpi == 0) dpi = 96;
    return clampDpiScale(static_cast<float>(dpi) / 96.0f);
}

static void computeWindowDims(float scale, float dpiScale, int& outW, int& outH) {
    float sc = clampScale(scale);
    float d = clampDpiScale(dpiScale);
    int bubbleZoneH = static_cast<int>(std::round(BUBBLE_ZONE_H * d));
    int petBox = static_cast<int>(std::round(96.0f * sc * d));
    outW = std::max(static_cast<int>(std::round(264.0f * d)), petBox + static_cast<int>(std::round(60.0f * d)));
    outH = bubbleZoneH + petBox + static_cast<int>(std::round(22.0f * d));
}

// ---------------- Helpers ----------------

static uint32_t parseHexRgb(const std::string& hex) {
    if (hex.size() < 7 || hex[0] != '#') return 0xFFFFFFFF;
    uint32_t v = static_cast<uint32_t>(std::strtoul(hex.c_str() + 1, nullptr, 16));
    uint8_t r = (v >> 16) & 0xFF;
    uint8_t g = (v >> 8) & 0xFF;
    uint8_t b = v & 0xFF;
    return (0xFFu << 24) | (r << 16) | (g << 8) | b;
}

static std::wstring utf8ToWide(const std::string& s) {
    if (s.empty()) return {};
    int needed = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
    if (needed <= 0) return {};
    std::wstring out(needed, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), &out[0], needed);
    return out;
}

static std::string wideToUtf8(const std::wstring& w) {
    if (w.empty()) return {};
    int needed = WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), nullptr, 0, nullptr, nullptr);
    if (needed <= 0) return {};
    std::string out(needed, '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), &out[0], needed, nullptr, nullptr);
    return out;
}

static std::wstring toLowerWide(std::wstring s) {
    for (wchar_t& ch : s) ch = static_cast<wchar_t>(towlower(ch));
    return s;
}

static std::string readFileUtf8(const std::string& path) {
    std::wstring wp = utf8ToWide(path);
    HANDLE h = CreateFileW(wp.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return {};
    DWORD sz = GetFileSize(h, nullptr);
    if (sz == INVALID_FILE_SIZE || sz > 4 * 1024 * 1024) {
        CloseHandle(h);
        return {};
    }
    std::string out(sz, '\0');
    DWORD readBytes = 0;
    ReadFile(h, &out[0], sz, &readBytes, nullptr);
    CloseHandle(h);
    out.resize(readBytes);
    return out;
}

static void readBridgeConfigFromDisk(int& outPort, std::string& outToken) {
    outPort = 48765;
    outToken.clear();
    wchar_t buf[MAX_PATH];
    std::wstring path;
    DWORD len = GetEnvironmentVariableW(L"PLUGIN_DATA", buf, MAX_PATH);
    if (len > 0 && len < MAX_PATH) {
        path = std::wstring(buf) + L"\\bridge.json";
    } else {
        len = GetEnvironmentVariableW(L"USERPROFILE", buf, MAX_PATH);
        if (len > 0 && len < MAX_PATH) {
            path = std::wstring(buf) + L"\\.gemini\\antigravity\\plugin-data\\antigravity-pet\\bridge.json";
        }
    }
    if (path.empty()) return;
    std::string content = readFileUtf8(wideToUtf8(path));
    JsonVal root;
    if (parseJson(content, root)) {
        if (const JsonVal* p = root.get("port")) {
            int port = static_cast<int>(p->num(48765));
            if (port > 0 && port <= 65535) outPort = port;
        }
        if (const JsonVal* t = root.get("token")) {
            outToken = t->str("");
        }
    }
}

static bool loadSpritesFile(const std::string& path) {
    std::string raw = readFileUtf8(path);
    if (raw.empty()) return false;
    JsonVal root;
    if (!parseJson(raw, root)) return false;

    const JsonVal* charsVal = root.get("characters");
    if (!charsVal || charsVal->type != JsonVal::JObj) return false;

    g_chars.clear();
    for (const auto& kv : charsVal->obj) {
        CharacterSprites cs;
        cs.id = kv.first;
        if (const JsonVal* pals = kv.second.get("palettes")) {
            for (const auto& pVal : pals->arr) {
                Palette pal;
                pal.id = pVal.get("id") ? pVal.get("id")->str() : "";
                if (const JsonVal* cols = pVal.get("colors")) {
                    for (const auto& ckv : cols->obj) {
                        if (!ckv.first.empty()) {
                            unsigned char idx = static_cast<unsigned char>(ckv.first[0]);
                            pal.colors[idx] = parseHexRgb(ckv.second.str());
                            pal.hasColor[idx] = true;
                        }
                    }
                }
                cs.palettes.push_back(std::move(pal));
            }
        }
        if (const JsonVal* st = kv.second.get("states")) {
            for (const auto& skv : st->obj) {
                std::vector<std::vector<std::string>> frames;
                for (const auto& fVal : skv.second.arr) {
                    std::vector<std::string> grid;
                    for (const auto& rowVal : fVal.arr) {
                        grid.push_back(rowVal.str());
                    }
                    frames.push_back(std::move(grid));
                }
                cs.states[skv.first] = std::move(frames);
            }
        }
        g_chars[cs.id] = std::move(cs);
    }

    g_accessories.clear();
    if (const JsonVal* accs = root.get("accessories")) {
        for (const auto& kv : accs->obj) {
            AccessorySprite as;
            as.id = kv.first;
            if (const JsonVal* cols = kv.second.get("colors")) {
                for (const auto& ckv : cols->obj) {
                    if (!ckv.first.empty()) {
                        unsigned char idx = static_cast<unsigned char>(ckv.first[0]);
                        as.colors[idx] = parseHexRgb(ckv.second.str());
                        as.hasColor[idx] = true;
                    }
                }
            }
            if (const JsonVal* gr = kv.second.get("grid")) {
                for (const auto& r : gr->arr) {
                    as.grid.push_back(r.str());
                }
            }
            g_accessories[as.id] = std::move(as);
        }
    }
    return !g_chars.empty();
}

// ---------------- Antigravity Window Detection & Docking ----------------

static bool isAntigravityWindow(HWND hwnd) {
    if (!hwnd || hwnd == g_hwnd || !IsWindow(hwnd) || !IsWindowVisible(hwnd) || IsIconic(hwnd)) {
        return false;
    }

    RECT r{};
    if (!GetWindowRect(hwnd, &r)) return false;
    if ((r.right - r.left) < 320 || (r.bottom - r.top) < 200) return false;

    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (hwnd == g_cachedFgHwnd && pid == g_cachedFgPid && pid != 0) {
        return g_cachedFgIsAgy;
    }

    bool matched = false;
    bool checkedProc = false;
    if (pid != 0) {
        HANDLE hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
        if (hProc) {
            wchar_t pathBuf[MAX_PATH]{};
            DWORD sz = MAX_PATH;
            bool ok = QueryFullProcessImageNameW(hProc, 0, pathBuf, &sz) != 0;
            CloseHandle(hProc);
            if (ok && sz > 0) {
                checkedProc = true;
                std::wstring full = toLowerWide(std::wstring(pathBuf, sz));
                size_t slash = full.find_last_of(L"\\/");
                std::wstring base = (slash == std::wstring::npos) ? full : full.substr(slash + 1);
                if (base == L"antigravity.exe" || base.find(L"antigravity") != std::wstring::npos) {
                    matched = true;
                }
            }
        }
    }

    if (!checkedProc) {
        wchar_t titleBuf[256]{};
        int tlen = GetWindowTextW(hwnd, titleBuf, 256);
        if (tlen > 0) {
            std::wstring title = toLowerWide(std::wstring(titleBuf, tlen));
            if (title.find(L"antigravity") != std::wstring::npos) {
                matched = true;
            }
        }
    }

    g_cachedFgHwnd = hwnd;
    g_cachedFgPid = pid;
    g_cachedFgIsAgy = matched;
    return matched;
}

static void renderOverlayFrame();

static UINT desiredAnimIntervalMs(const PetVisualState& st, bool visible) {
    if (!visible) return 0;
    if (st.renderStyle == "pixel") return 420;
    if (st.mood == "sleep") return 120;
    if (st.mood == "idle") return 66;
    return 40;
}

static void updateAnimTimer(HWND hwnd) {
    if (!hwnd) return;
    PetVisualState st;
    EnterCriticalSection(&g_cs);
    st = g_state;
    LeaveCriticalSection(&g_cs);

    bool visible = IsWindowVisible(hwnd) != FALSE;
    UINT nextMs = desiredAnimIntervalMs(st, visible);
    if (nextMs == g_animIntervalMs) return;

    if (g_animIntervalMs != 0) {
        KillTimer(hwnd, TIMER_ANIM);
    }
    g_animIntervalMs = nextMs;
    if (nextMs != 0) {
        g_lastAnimTick = GetTickCount64();
        SetTimer(hwnd, TIMER_ANIM, nextMs, nullptr);
    }
}

static void syncWithAntigravityWindow(HWND hwnd) {
    if (g_standalone) {
        float nextDpi = queryWindowDpiScale(hwnd);
        bool dpiChanged = std::abs(nextDpi - g_dpiScale) > 0.01f;
        if (dpiChanged) {
            g_dpiScale = nextDpi;
            float curScale = 1.0f;
            EnterCriticalSection(&g_cs);
            curScale = g_state.petScale;
            LeaveCriticalSection(&g_cs);
            computeWindowDims(curScale, g_dpiScale, g_winW, g_winH);
            g_lastPlacedX = INT_MIN;
        }
        RECT wa{};
        SystemParametersInfoW(SPI_GETWORKAREA, 0, &wa, 0);
        int physOffX = static_cast<int>(std::round(g_offsetX * g_dpiScale));
        int physOffY = static_cast<int>(std::round(g_offsetY * g_dpiScale));
        int x = wa.right - g_winW + physOffX;
        int y = wa.bottom - g_winH + physOffY;
        if (wa.right - wa.left >= g_winW) {
            x = std::max(static_cast<int>(wa.left), std::min(x, static_cast<int>(wa.right) - g_winW));
        }
        if (wa.bottom - wa.top >= g_winH) {
            y = std::max(static_cast<int>(wa.top), std::min(y, static_cast<int>(wa.bottom) - g_winH));
        }
        if (!g_dragging && (x != g_lastPlacedX || y != g_lastPlacedY)) {
            SetWindowPos(hwnd, HWND_TOPMOST, x, y, g_winW, g_winH, SWP_NOACTIVATE);
            g_lastPlacedX = x;
            g_lastPlacedY = y;
        }
        if (!IsWindowVisible(hwnd)) {
            ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            renderOverlayFrame();
        } else if (dpiChanged) {
            renderOverlayFrame();
        }
        updateAnimTimer(hwnd);
        return;
    }

    HWND fg = GetForegroundWindow();
    HWND targetAgy = nullptr;
    if (isAntigravityWindow(fg)) {
        targetAgy = fg;
    } else if ((fg == hwnd || g_dragging || g_menuOpen) && g_lastAgyHwnd && isAntigravityWindow(g_lastAgyHwnd)) {
        targetAgy = g_lastAgyHwnd;
    }

    if (targetAgy) {
        g_lastAgyHwnd = targetAgy;
        float nextDpi = queryWindowDpiScale(targetAgy);
        bool dpiChanged = std::abs(nextDpi - g_dpiScale) > 0.01f;
        if (dpiChanged) {
            g_dpiScale = nextDpi;
            float curScale = 1.0f;
            EnterCriticalSection(&g_cs);
            curScale = g_state.petScale;
            LeaveCriticalSection(&g_cs);
            computeWindowDims(curScale, g_dpiScale, g_winW, g_winH);
            g_lastPlacedX = INT_MIN;
        }
        RECT agyRect{};
        if (GetWindowRect(targetAgy, &agyRect)) {
            int physOffX = static_cast<int>(std::round(g_offsetX * g_dpiScale));
            int physOffY = static_cast<int>(std::round(g_offsetY * g_dpiScale));
            int x = agyRect.right - g_winW + physOffX;
            int y = agyRect.bottom - g_winH + physOffY;

            if (agyRect.right - agyRect.left >= g_winW) {
                x = std::max(static_cast<int>(agyRect.left), std::min(x, static_cast<int>(agyRect.right) - g_winW));
            }
            if (agyRect.bottom - agyRect.top >= g_winH) {
                y = std::max(static_cast<int>(agyRect.top), std::min(y, static_cast<int>(agyRect.bottom) - g_winH));
            }

            if (!g_dragging && (x != g_lastPlacedX || y != g_lastPlacedY)) {
                SetWindowPos(hwnd, HWND_TOPMOST, x, y, g_winW, g_winH, SWP_NOACTIVATE);
                g_lastPlacedX = x;
                g_lastPlacedY = y;
            }
            if (!IsWindowVisible(hwnd)) {
                ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                renderOverlayFrame();
            } else if (dpiChanged) {
                renderOverlayFrame();
            }
            updateAnimTimer(hwnd);
        }
    } else {
        if (IsWindowVisible(hwnd)) {
            ShowWindow(hwnd, SW_HIDE);
        }
        updateAnimTimer(hwnd);
    }
}

// ---------------- Built-in 8-bit PCM Chiptune Synth ----------------

struct ToneNote {
    float freq;
    int ms;
};

static void play8BitSfx(const std::string& type) {
    std::vector<ToneNote> notes;
    if (type == "click") {
        notes = {{523.25f, 45}};
    } else if (type == "happy") {
        notes = {{523.25f, 55}, {659.25f, 55}, {783.99f, 85}};
    } else if (type == "snack") {
        notes = {{440.0f, 55}, {587.33f, 55}, {880.0f, 95}};
    } else if (type == "celebrate") {
        notes = {{523.25f, 65}, {659.25f, 65}, {783.99f, 65}, {1046.5f, 130}};
    } else if (type == "levelup") {
        notes = {{523.25f, 55}, {659.25f, 55}, {783.99f, 55}, {1046.5f, 75}, {1318.5f, 140}};
    } else if (type == "approval") {
        notes = {{587.33f, 75}, {880.0f, 110}};
    } else if (type == "error") {
        notes = {{329.63f, 85}, {220.0f, 145}};
    } else {
        notes = {{659.25f, 55}, {783.99f, 75}};
    }

    constexpr uint32_t sampleRate = 22050;
    std::vector<uint8_t> pcm;
    for (const auto& n : notes) {
        uint32_t count = (sampleRate * static_cast<uint32_t>(n.ms)) / 1000;
        uint32_t gap = (sampleRate * 12) / 1000;
        float period = sampleRate / n.freq;
        for (uint32_t i = 0; i < count; ++i) {
            float phase = std::fmod(static_cast<float>(i), period) / period;
            float env = 1.0f - (static_cast<float>(i) / static_cast<float>(count));
            int8_t wave = (phase < 0.5f) ? 1 : -1;
            int val = 128 + static_cast<int>(wave * 24.0f * env);
            pcm.push_back(static_cast<uint8_t>(val < 0 ? 0 : (val > 255 ? 255 : val)));
        }
        pcm.insert(pcm.end(), gap, 128);
    }

    uint32_t dataBytes = static_cast<uint32_t>(pcm.size());
    uint32_t riffSize = 36 + dataBytes;
    g_activeWav.resize(44 + dataBytes);

    auto put32 = [&](size_t off, uint32_t v) {
        g_activeWav[off + 0] = static_cast<uint8_t>(v & 0xFF);
        g_activeWav[off + 1] = static_cast<uint8_t>((v >> 8) & 0xFF);
        g_activeWav[off + 2] = static_cast<uint8_t>((v >> 16) & 0xFF);
        g_activeWav[off + 3] = static_cast<uint8_t>((v >> 24) & 0xFF);
    };
    auto put16 = [&](size_t off, uint16_t v) {
        g_activeWav[off + 0] = static_cast<uint8_t>(v & 0xFF);
        g_activeWav[off + 1] = static_cast<uint8_t>((v >> 8) & 0xFF);
    };

    std::memcpy(&g_activeWav[0], "RIFF", 4);
    put32(4, riffSize);
    std::memcpy(&g_activeWav[8], "WAVE", 4);
    std::memcpy(&g_activeWav[12], "fmt ", 4);
    put32(16, 16);
    put16(20, 1);          // PCM
    put16(22, 1);          // Mono
    put32(24, sampleRate); // Hz
    put32(28, sampleRate); // ByteRate
    put16(32, 1);          // BlockAlign
    put16(34, 8);          // 8-bit
    std::memcpy(&g_activeWav[36], "data", 4);
    put32(40, dataBytes);
    std::memcpy(&g_activeWav[44], pcm.data(), dataBytes);

    PlaySoundW(reinterpret_cast<LPCWSTR>(g_activeWav.data()), nullptr, SND_MEMORY | SND_ASYNC | SND_NODEFAULT);
}

// ---------------- Async Bridge POST Helper ----------------

struct PostParam {
    std::string jsonBody;
};

static DWORD WINAPI postInteractProc(LPVOID param) {
    PostParam* p = static_cast<PostParam*>(param);
    if (!p) return 0;

    HINTERNET hSession = WinHttpOpen(L"AntigravityPetOverlay/1.0", WINHTTP_ACCESS_TYPE_NO_PROXY, nullptr, nullptr, 0);
    if (hSession) {
        WinHttpSetTimeouts(hSession, 500, 500, 500, 1000);
        HINTERNET hConn = WinHttpConnect(hSession, L"127.0.0.1", static_cast<INTERNET_PORT>(g_port), 0);
        if (hConn) {
            HINTERNET hReq = WinHttpOpenRequest(hConn, L"POST", L"/interact", nullptr, WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, 0);
            if (hReq) {
                std::wstring hdrs = L"Content-Type: application/json; charset=utf-8\r\n";
                if (!g_token.empty()) {
                    hdrs += L"Authorization: Bearer " + utf8ToWide(g_token) + L"\r\n";
                }
                if (WinHttpSendRequest(hReq, hdrs.c_str(), static_cast<DWORD>(-1L), const_cast<char*>(p->jsonBody.data()), static_cast<DWORD>(p->jsonBody.size()), static_cast<DWORD>(p->jsonBody.size()), 0)) {
                    WinHttpReceiveResponse(hReq, nullptr);
                }
                WinHttpCloseHandle(hReq);
            }
            WinHttpCloseHandle(hConn);
        }
        WinHttpCloseHandle(hSession);
    }
    delete p;
    return 0;
}

static void sendInteractAsync(const std::string& jsonBody) {
    PostParam* p = new PostParam{jsonBody};
    HANDLE th = CreateThread(nullptr, 0, postInteractProc, p, 0, nullptr);
    if (th) CloseHandle(th);
    else delete p;
}

// ---------------- SSE Listener Thread ----------------

static void applyStateJson(const JsonVal& root) {
    EnterCriticalSection(&g_cs);
    if (const JsonVal* v = root.get("character")) g_state.character = v->str(g_state.character);
    if (const JsonVal* v = root.get("palette")) g_state.palette = v->str(g_state.palette);
    if (const JsonVal* v = root.get("accessory")) g_state.accessory = v->str(g_state.accessory);
    if (const JsonVal* v = root.get("renderStyle")) {
        std::string rs = v->str("smooth");
        g_state.renderStyle = (rs == "pixel") ? "pixel" : "smooth";
    }
    if (const JsonVal* v = root.get("petScale")) {
        g_state.petScale = clampScale(static_cast<float>(v->num(1.0)));
    }
    if (const JsonVal* v = root.get("language")) g_state.language = v->str(g_state.language);
    if (const JsonVal* v = root.get("mood")) g_state.mood = v->str(g_state.mood);
    if (const JsonVal* v = root.get("bubbleText")) g_state.bubbleText = v->str("");
    if (const JsonVal* tt = root.get("taskTracker")) {
        if (const JsonVal* a = tt->get("active")) g_state.taskActive = a->boolean(false);
        if (const JsonVal* lc = tt->get("lastCompleted")) g_state.lastCompleted = lc->str("");
    }
    if (const JsonVal* v = root.get("muted")) g_state.muted = v->boolean(true);
    if (const JsonVal* v = root.get("level")) g_state.level = static_cast<int>(v->num(1));
    if (const JsonVal* v = root.get("sfxSeq")) g_state.sfxSeq = static_cast<int>(v->num(0));
    if (const JsonVal* v = root.get("sfxType")) g_state.sfxType = v->str("none");
    if (const JsonVal* v = root.get("sfxTarget")) g_state.sfxTarget = v->str("none");
    if (const JsonVal* off = root.get("overlayOffset")) {
        if (const JsonVal* dx = off->get("dx")) g_state.offsetX = static_cast<int>(dx->num(-18));
        if (const JsonVal* dy = off->get("dy")) g_state.offsetY = static_cast<int>(dy->num(-12));
    }
    if (const JsonVal* v = root.get("overlayDockMode")) {
        std::string dm = v->str("docked");
        g_state.overlayDockMode = (dm == "standalone") ? "standalone" : "docked";
    }
    LeaveCriticalSection(&g_cs);

    if (g_hwnd) PostMessageW(g_hwnd, WM_STATE_UPDATE, 0, 0);
}

static DWORD WINAPI sseThreadProc(LPVOID) {
    ULONGLONG firstDisconnectTick = 0;

    while (WaitForSingleObject(g_stopEvent, 0) != WAIT_OBJECT_0) {
        HINTERNET hSession = WinHttpOpen(L"AntigravityPetOverlay/1.0", WINHTTP_ACCESS_TYPE_NO_PROXY, nullptr, nullptr, 0);
        if (!hSession) {
            Sleep(1000);
            continue;
        }
        WinHttpSetTimeouts(hSession, 1000, 1000, 2000, 15000);

        HINTERNET hConn = WinHttpConnect(hSession, L"127.0.0.1", static_cast<INTERNET_PORT>(g_port), 0);
        HINTERNET hReq = hConn ? WinHttpOpenRequest(hConn, L"GET", L"/events", nullptr, WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, 0) : nullptr;

        bool ok = false;
        std::wstring sseHdrs;
        if (!g_token.empty()) {
            sseHdrs = L"Authorization: Bearer " + utf8ToWide(g_token) + L"\r\n";
        }
        LPCWSTR hdrPtr = sseHdrs.empty() ? WINHTTP_NO_ADDITIONAL_HEADERS : sseHdrs.c_str();
        if (hReq && WinHttpSendRequest(hReq, hdrPtr, static_cast<DWORD>(sseHdrs.size()), nullptr, 0, 0, 0) && WinHttpReceiveResponse(hReq, nullptr)) {
            DWORD statusCode = 0;
            DWORD statusSize = sizeof(statusCode);
            WinHttpQueryHeaders(hReq, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_HEADER_NAME_BY_INDEX, &statusCode, &statusSize, WINHTTP_NO_HEADER_INDEX);
            if (statusCode == 200) {
                ok = true;
                firstDisconnectTick = 0;

                std::string streamBuf;
                std::string currentEvent = "message";
                char chunk[4096];

                while (WaitForSingleObject(g_stopEvent, 0) != WAIT_OBJECT_0) {
                    DWORD avail = 0;
                    if (!WinHttpQueryDataAvailable(hReq, &avail)) break;
                    if (avail == 0) break;
                    DWORD toRead = (avail < sizeof(chunk)) ? avail : static_cast<DWORD>(sizeof(chunk));
                    DWORD got = 0;
                    if (!WinHttpReadData(hReq, chunk, toRead, &got) || got == 0) break;
                    streamBuf.append(chunk, got);

                    size_t pos = 0;
                    while (true) {
                        size_t nl = streamBuf.find('\n', pos);
                        if (nl == std::string::npos) break;
                        std::string line = streamBuf.substr(pos, nl - pos);
                        if (!line.empty() && line.back() == '\r') line.pop_back();
                        pos = nl + 1;

                        if (line.empty()) {
                            currentEvent = "message";
                        } else if (line.rfind("event:", 0) == 0) {
                            currentEvent = line.substr(6);
                            while (!currentEvent.empty() && currentEvent.front() == ' ') currentEvent.erase(currentEvent.begin());
                        } else if (line.rfind("data:", 0) == 0) {
                            std::string dataStr = line.substr(5);
                            while (!dataStr.empty() && dataStr.front() == ' ') dataStr.erase(dataStr.begin());
                            if (currentEvent == "shutdown") {
                                if (g_hwnd) PostMessageW(g_hwnd, WM_CLOSE, 0, 0);
                                WinHttpCloseHandle(hReq);
                                WinHttpCloseHandle(hConn);
                                WinHttpCloseHandle(hSession);
                                return 0;
                            } else if (currentEvent == "state") {
                                JsonVal root;
                                if (parseJson(dataStr, root)) {
                                    applyStateJson(root);
                                }
                            }
                        }
                    }
                    if (pos > 0) streamBuf.erase(0, pos);
                }
            }
        }

        if (hReq) WinHttpCloseHandle(hReq);
        if (hConn) WinHttpCloseHandle(hConn);
        WinHttpCloseHandle(hSession);

        if (WaitForSingleObject(g_stopEvent, 0) == WAIT_OBJECT_0) break;

        if (!ok) {
            if (firstDisconnectTick == 0) firstDisconnectTick = GetTickCount64();
            if (!g_standalone && (GetTickCount64() - firstDisconnectTick >= 10000)) {
                if (g_hwnd) PostMessageW(g_hwnd, WM_CLOSE, 0, 0);
                return 0;
            }
        } else {
            firstDisconnectTick = GetTickCount64();
        }
        Sleep(1000);
    }
    return 0;
}

// ---------------- Rendering via Premultiplied 32-bit ARGB DIB + GDI+ ----------------

static bool ensureDibBuffer(HDC screenDc, int w, int h) {
    if (g_dibBmp && g_dibW == w && g_dibH == h && g_dibBits) {
        return true;
    }
    if (g_dibBmp) {
        DeleteObject(g_dibBmp);
        g_dibBmp = nullptr;
        g_dibBits = nullptr;
    }
    BITMAPINFO bmi{};
    bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    bmi.bmiHeader.biWidth = w;
    bmi.bmiHeader.biHeight = -h;
    bmi.bmiHeader.biPlanes = 1;
    bmi.bmiHeader.biBitCount = 32;
    bmi.bmiHeader.biCompression = BI_RGB;

    void* bits = nullptr;
    HBITMAP bmp = CreateDIBSection(screenDc, &bmi, DIB_RGB_COLORS, &bits, nullptr, 0);
    if (!bmp || !bits) {
        if (bmp) DeleteObject(bmp);
        g_dibW = 0;
        g_dibH = 0;
        return false;
    }
    g_dibBmp = bmp;
    g_dibBits = bits;
    g_dibW = w;
    g_dibH = h;
    return true;
}

static Gdiplus::Color gpCol(uint32_t rgb, BYTE alpha = 255) {
    return Gdiplus::Color(alpha, static_cast<BYTE>((rgb >> 16) & 0xFF),
                          static_cast<BYTE>((rgb >> 8) & 0xFF),
                          static_cast<BYTE>(rgb & 0xFF));
}

static Gdiplus::Color lerpCol(Gdiplus::Color a, Gdiplus::Color b, float t) {
    if (t < 0.0f) t = 0.0f;
    if (t > 1.0f) t = 1.0f;
    BYTE r = static_cast<BYTE>(a.GetR() + (b.GetR() - a.GetR()) * t);
    BYTE g = static_cast<BYTE>(a.GetG() + (b.GetG() - a.GetG()) * t);
    BYTE bl = static_cast<BYTE>(a.GetB() + (b.GetB() - a.GetB()) * t);
    BYTE al = static_cast<BYTE>(a.GetA() + (b.GetA() - a.GetA()) * t);
    return Gdiplus::Color(al, r, g, bl);
}

static uint32_t palColorOr(const Palette* pal, unsigned char slot, uint32_t fallback) {
    if (pal && pal->hasColor[slot]) return pal->colors[slot];
    return fallback;
}

static void addRoundedRectPath(Gdiplus::GraphicsPath& path, float x, float y, float w, float h, float rad) {
    float d = rad * 2.0f;
    if (d > w) d = w;
    if (d > h) d = h;
    path.AddArc(x, y, d, d, 180.0f, 90.0f);
    path.AddArc(x + w - d, y, d, d, 270.0f, 90.0f);
    path.AddArc(x + w - d, y + h - d, d, d, 0.0f, 90.0f);
    path.AddArc(x, y + h - d, d, d, 90.0f, 90.0f);
    path.CloseFigure();
}

static void fillEllipseCenter(Gdiplus::Graphics& g, const Gdiplus::Brush& b, float cx, float cy, float rx, float ry) {
    g.FillEllipse(&b, cx - rx, cy - ry, rx * 2.0f, ry * 2.0f);
}

static void drawEllipseCenter(Gdiplus::Graphics& g, const Gdiplus::Pen& p, float cx, float cy, float rx, float ry) {
    g.DrawEllipse(&p, cx - rx, cy - ry, rx * 2.0f, ry * 2.0f);
}

static void drawSmartBubble(Gdiplus::Graphics& g, const std::wstring& text, const std::string& mood,
                            bool isPeek, bool taskActive, int winW, float bubbleBottomY, float dpiScale) {
    if (text.empty()) return;
    float d = clampDpiScale(dpiScale);

    Gdiplus::FontFamily ff(L"Segoe UI");
    Gdiplus::Font font(&ff, 11.5f * d, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
    Gdiplus::StringFormat fmt;
    fmt.SetAlignment(Gdiplus::StringAlignmentCenter);
    fmt.SetLineAlignment(Gdiplus::StringAlignmentCenter);
    fmt.SetTrimming(Gdiplus::StringTrimmingEllipsisWord);

    float maxTextW = static_cast<float>(winW) - 32.0f * d;
    Gdiplus::RectF layoutRect(0.0f, 0.0f, maxTextW, 68.0f * d);
    Gdiplus::RectF bound;
    g.MeasureString(text.c_str(), -1, &font, layoutRect, &fmt, &bound);

    float textW = std::max(54.0f * d, std::min(maxTextW, bound.Width + 6.0f * d));
    float textH = std::max(18.0f * d, std::min(68.0f * d, bound.Height + 2.0f * d));

    float boxW = textW + 20.0f * d;
    float boxH = textH + 14.0f * d;
    float boxX = (static_cast<float>(winW) - boxW) * 0.5f;
    float boxY = std::max(4.0f * d, bubbleBottomY - boxH - 6.0f * d);

    Gdiplus::Color accent(255, 56, 189, 248);
    if (mood == "error") accent = Gdiplus::Color(255, 244, 63, 94);
    else if (mood == "celebrate" || mood == "happy") accent = Gdiplus::Color(255, 34, 197, 94);
    else if (mood == "approval") accent = Gdiplus::Color(255, 245, 158, 11);
    else if (taskActive) accent = Gdiplus::Color(255, 56, 189, 248);
    else if (isPeek) accent = Gdiplus::Color(220, 148, 163, 184);

    float rad = 10.0f * d;

    // Drop shadow
    {
        Gdiplus::GraphicsPath shadowPath;
        addRoundedRectPath(shadowPath, boxX + 1.5f * d, boxY + 2.5f * d, boxW, boxH, rad);
        Gdiplus::SolidBrush shBrush(Gdiplus::Color(90, 0, 0, 0));
        g.FillPath(&shBrush, &shadowPath);
    }

    // Main bubble body
    Gdiplus::GraphicsPath boxPath;
    addRoundedRectPath(boxPath, boxX, boxY, boxW, boxH, rad);
    BYTE bgAlpha = isPeek ? 222 : 242;
    Gdiplus::LinearGradientBrush bgBrush(
        Gdiplus::PointF(boxX, boxY),
        Gdiplus::PointF(boxX, boxY + boxH),
        Gdiplus::Color(bgAlpha, 26, 35, 55),
        Gdiplus::Color(bgAlpha, 15, 22, 36)
    );
    g.FillPath(&bgBrush, &boxPath);

    Gdiplus::Pen borderPen(accent, 1.8f * d);
    g.DrawPath(&borderPen, &boxPath);

    // Pointer triangle
    float cx = static_cast<float>(winW) * 0.5f;
    Gdiplus::PointF tri[3] = {
        {cx - 6.0f * d, boxY + boxH - 0.5f * d},
        {cx + 6.0f * d, boxY + boxH - 0.5f * d},
        {cx, boxY + boxH + 6.5f * d},
    };
    Gdiplus::SolidBrush triFill(Gdiplus::Color(bgAlpha, 15, 22, 36));
    g.FillPolygon(&triFill, tri, 3);
    g.DrawLine(&borderPen, cx - 5.5f * d, boxY + boxH, cx, boxY + boxH + 6.5f * d);
    g.DrawLine(&borderPen, cx + 5.5f * d, boxY + boxH, cx, boxY + boxH + 6.5f * d);

    Gdiplus::SolidBrush textBrush(Gdiplus::Color(255, 248, 250, 252));
    Gdiplus::RectF textRect(boxX + 9.0f * d, boxY + 6.0f * d, boxW - 18.0f * d, boxH - 12.0f * d);
    g.DrawString(text.c_str(), -1, &font, textRect, &fmt, &textBrush);
}

static void drawChibiEyesAndMouth(Gdiplus::Graphics& g, float faceCx, float faceCy, float s,
                                  const std::string& mood, bool blinking,
                                  Gdiplus::Color eyeCol, Gdiplus::Color outlineCol,
                                  Gdiplus::Color blushCol, Gdiplus::Color alertCol,
                                  Gdiplus::Color goldCol, float t, bool isDarkVisor = false) {
    float eyeDx = 11.5f * s;
    float eyeY = faceCy - 1.5f * s;
    float eyeRx = 3.8f * s;
    float eyeRy = 4.6f * s;

    // Rosy blush
    if (!isDarkVisor) {
        Gdiplus::SolidBrush blush(Gdiplus::Color(mood == "happy" || mood == "celebrate" ? 165 : 105,
                                                 blushCol.GetR(), blushCol.GetG(), blushCol.GetB()));
        fillEllipseCenter(g, blush, faceCx - 16.5f * s, faceCy + 4.8f * s, 4.6f * s, 2.7f * s);
        fillEllipseCenter(g, blush, faceCx + 16.5f * s, faceCy + 4.8f * s, 4.6f * s, 2.7f * s);
    }

    Gdiplus::Pen linePen(isDarkVisor ? eyeCol : outlineCol, std::max(1.5f, 2.1f * s));
    linePen.SetStartCap(Gdiplus::LineCapRound);
    linePen.SetEndCap(Gdiplus::LineCapRound);
    linePen.SetLineJoin(Gdiplus::LineJoinRound);

    if (mood == "sleep") {
        // Closed sleepy arcs
        g.DrawArc(&linePen, faceCx - eyeDx - eyeRx, eyeY - 1.5f * s, eyeRx * 2.0f, 5.0f * s, 15.0f, 150.0f);
        g.DrawArc(&linePen, faceCx + eyeDx - eyeRx, eyeY - 1.5f * s, eyeRx * 2.0f, 5.0f * s, 15.0f, 150.0f);
        Gdiplus::SolidBrush mBrush(outlineCol);
        fillEllipseCenter(g, mBrush, faceCx, faceCy + 6.5f * s, 2.2f * s, 2.2f * s);
        return;
    }

    if (mood == "error") {
        Gdiplus::Pen xPen(alertCol, std::max(1.8f, 2.4f * s));
        xPen.SetStartCap(Gdiplus::LineCapRound);
        xPen.SetEndCap(Gdiplus::LineCapRound);
        for (int side : {-1, 1}) {
            float ex = faceCx + side * eyeDx;
            float d = 3.2f * s;
            g.DrawLine(&xPen, ex - d, eyeY - d, ex + d, eyeY + d);
            g.DrawLine(&xPen, ex + d, eyeY - d, ex - d, eyeY + d);
        }
        g.DrawArc(&xPen, faceCx - 6.0f * s, faceCy + 5.0f * s, 12.0f * s, 6.0f * s, 200.0f, 140.0f);
        return;
    }

    if (mood == "happy" || mood == "celebrate") {
        // Cheerful ^^ eyes
        for (int side : {-1, 1}) {
            float ex = faceCx + side * eyeDx;
            g.DrawArc(&linePen, ex - 4.2f * s, eyeY - 2.0f * s, 8.4f * s, 6.5f * s, 195.0f, 150.0f);
        }
        Gdiplus::SolidBrush mouthFill(isDarkVisor ? goldCol : Gdiplus::Color(255, 244, 114, 132));
        Gdiplus::GraphicsPath mp;
        mp.AddArc(faceCx - 5.2f * s, faceCy + 2.5f * s, 10.4f * s, 8.0f * s, 0.0f, 180.0f);
        mp.CloseFigure();
        g.FillPath(&mouthFill, &mp);
        g.DrawPath(&linePen, &mp);
        return;
    }

    if (blinking) {
        for (int side : {-1, 1}) {
            float ex = faceCx + side * eyeDx;
            g.DrawLine(&linePen, ex - 4.0f * s, eyeY, ex + 4.0f * s, eyeY);
        }
    } else {
        float lookX = 0.0f;
        float lookY = 0.0f;
        if (mood == "thinking" || mood == "approval") {
            lookX = std::sin(t * 2.2f) * 1.3f * s;
            lookY = -1.1f * s;
        } else if (mood == "coding" || mood == "terminal" || mood == "browsing") {
            lookX = std::sin(t * 5.0f) * 1.4f * s;
            lookY = 0.6f * s;
        }
        Gdiplus::SolidBrush iris(isDarkVisor ? eyeCol : outlineCol);
        Gdiplus::SolidBrush shine(Gdiplus::Color(245, 255, 255, 255));
        for (int side : {-1, 1}) {
            float ex = faceCx + side * eyeDx + lookX;
            float ey = eyeY + lookY;
            fillEllipseCenter(g, iris, ex, ey, eyeRx, eyeRy);
            fillEllipseCenter(g, shine, ex - 1.3f * s, ey - 1.6f * s, 1.45f * s, 1.65f * s);
            fillEllipseCenter(g, shine, ex + 1.2f * s, ey + 1.5f * s, 0.7f * s, 0.7f * s);
        }
    }

    // Mouth: cute 'w' or small smile
    if (mood == "thinking" || mood == "approval") {
        fillEllipseCenter(g, Gdiplus::SolidBrush(isDarkVisor ? eyeCol : outlineCol), faceCx + 1.0f * s, faceCy + 6.0f * s, 1.9f * s, 2.2f * s);
    } else {
        g.DrawArc(&linePen, faceCx - 4.4f * s, faceCy + 2.8f * s, 4.4f * s, 4.0f * s, 15.0f, 150.0f);
        g.DrawArc(&linePen, faceCx, faceCy + 2.8f * s, 4.4f * s, 4.0f * s, 15.0f, 150.0f);
    }
}

static void drawMoodParticles(Gdiplus::Graphics& g, float cx, float topY, float s,
                              const std::string& mood, float t,
                              Gdiplus::Color accent, Gdiplus::Color gold,
                              Gdiplus::Color alert, Gdiplus::Color blush) {
    Gdiplus::FontFamily ff(L"Segoe UI");
    Gdiplus::Font miniFont(&ff, std::max(10.0f, 12.0f * s), Gdiplus::FontStyleBold, Gdiplus::UnitPixel);

    if (mood == "sleep") {
        float drift = std::fmod(t * 0.7f, 1.0f);
        Gdiplus::SolidBrush b(Gdiplus::Color(static_cast<BYTE>(230 * (1.0f - drift * 0.5f)), accent.GetR(), accent.GetG(), accent.GetB()));
        g.DrawString(L"Zzz", -1, &miniFont, Gdiplus::PointF(cx + 18.0f * s, topY - (4.0f + drift * 12.0f) * s), &b);
    } else if (mood == "celebrate" || mood == "happy") {
        float pulse = std::abs(std::sin(t * 4.5f));
        Gdiplus::SolidBrush bGold(Gdiplus::Color(235, gold.GetR(), gold.GetG(), gold.GetB()));
        Gdiplus::SolidBrush bPink(Gdiplus::Color(235, blush.GetR(), blush.GetG(), blush.GetB()));
        const wchar_t* sym = (mood == "celebrate") ? L"\u2728" : L"\u2665";
        g.DrawString(sym, -1, &miniFont, Gdiplus::PointF(cx - 38.0f * s, topY + (2.0f - pulse * 8.0f) * s), mood == "celebrate" ? &bGold : &bPink);
        g.DrawString(sym, -1, &miniFont, Gdiplus::PointF(cx + 24.0f * s, topY + (4.0f - (1.0f - pulse) * 8.0f) * s), &bGold);
    } else if (mood == "coding") {
        Gdiplus::SolidBrush b(Gdiplus::Color(235, accent.GetR(), accent.GetG(), accent.GetB()));
        g.DrawString(L"</>", -1, &miniFont, Gdiplus::PointF(cx + 22.0f * s, topY + std::sin(t * 4.0f) * 3.0f * s), &b);
    } else if (mood == "terminal") {
        Gdiplus::SolidBrush b(Gdiplus::Color(235, gold.GetR(), gold.GetG(), gold.GetB()));
        g.DrawString(L">_", -1, &miniFont, Gdiplus::PointF(cx + 24.0f * s, topY + std::sin(t * 4.0f) * 3.0f * s), &b);
    } else if (mood == "approval") {
        Gdiplus::SolidBrush b(Gdiplus::Color(245, gold.GetR(), gold.GetG(), gold.GetB()));
        g.DrawString(L"!", -1, &miniFont, Gdiplus::PointF(cx + 26.0f * s, topY - std::abs(std::sin(t * 6.0f)) * 5.0f * s), &b);
    } else if (mood == "error") {
        Gdiplus::SolidBrush b(Gdiplus::Color(245, alert.GetR(), alert.GetG(), alert.GetB()));
        g.DrawString(L"?!", -1, &miniFont, Gdiplus::PointF(cx + 23.0f * s, topY + std::sin(t * 14.0f) * 2.0f * s), &b);
    } else if (mood == "thinking") {
        Gdiplus::SolidBrush b(Gdiplus::Color(220, accent.GetR(), accent.GetG(), accent.GetB()));
        float p = std::fmod(t * 1.4f, 3.0f);
        for (int i = 0; i < 3; ++i) {
            float r = (i <= static_cast<int>(p)) ? 2.4f * s : 1.4f * s;
            fillEllipseCenter(g, b, cx + (21.0f + i * 5.5f) * s, topY + (6.0f - i * 3.5f) * s, r, r);
        }
    }
}

static void drawSmoothAccessory(Gdiplus::Graphics& g, const std::string& accId, float headCx, float headCy, float s, float t) {
    if (accId == "none" || accId.empty()) return;
    if (accId == "crown") {
        float y = headCy - 24.0f * s;
        Gdiplus::PointF pts[7] = {
            {headCx - 11.0f * s, y + 8.0f * s},
            {headCx - 13.0f * s, y - 3.0f * s},
            {headCx - 5.0f * s, y + 3.0f * s},
            {headCx, y - 6.0f * s},
            {headCx + 5.0f * s, y + 3.0f * s},
            {headCx + 13.0f * s, y - 3.0f * s},
            {headCx + 11.0f * s, y + 8.0f * s},
        };
        Gdiplus::LinearGradientBrush gb(Gdiplus::PointF(headCx, y - 6.0f * s), Gdiplus::PointF(headCx, y + 8.0f * s),
                                        Gdiplus::Color(255, 253, 224, 71), Gdiplus::Color(255, 234, 179, 8));
        Gdiplus::Pen op(Gdiplus::Color(255, 113, 63, 18), std::max(1.4f, 1.8f * s));
        op.SetLineJoin(Gdiplus::LineJoinRound);
        g.FillPolygon(&gb, pts, 7);
        g.DrawPolygon(&op, pts, 7);
        fillEllipseCenter(g, Gdiplus::SolidBrush(Gdiplus::Color(255, 244, 63, 94)), headCx, y + 4.0f * s, 2.1f * s, 2.1f * s);
    } else if (accId == "halo") {
        float y = headCy - 27.0f * s + std::sin(t * 3.0f) * 1.8f * s;
        Gdiplus::Pen glow(Gdiplus::Color(110, 254, 240, 138), std::max(4.5f, 6.0f * s));
        Gdiplus::Pen ring(Gdiplus::Color(255, 250, 204, 21), std::max(2.0f, 2.6f * s));
        drawEllipseCenter(g, glow, headCx, y, 13.0f * s, 4.2f * s);
        drawEllipseCenter(g, ring, headCx, y, 13.0f * s, 4.2f * s);
    } else if (accId == "headphones") {
        Gdiplus::Pen band(Gdiplus::Color(255, 51, 65, 85), std::max(3.0f, 4.0f * s));
        band.SetStartCap(Gdiplus::LineCapRound);
        band.SetEndCap(Gdiplus::LineCapRound);
        g.DrawArc(&band, headCx - 24.0f * s, headCy - 23.0f * s, 48.0f * s, 32.0f * s, 192.0f, 156.0f);
        Gdiplus::SolidBrush cup(Gdiplus::Color(255, 30, 41, 59));
        Gdiplus::SolidBrush pad(Gdiplus::Color(255, 56, 189, 248));
        for (int side : {-1, 1}) {
            float ex = headCx + side * 24.5f * s;
            fillEllipseCenter(g, cup, ex, headCy - 1.0f * s, 4.8f * s, 7.2f * s);
            fillEllipseCenter(g, pad, ex - side * 1.0f * s, headCy - 1.0f * s, 2.2f * s, 4.8f * s);
        }
    } else if (accId == "glasses") {
        Gdiplus::Pen frame(Gdiplus::Color(255, 30, 41, 59), std::max(1.8f, 2.2f * s));
        Gdiplus::SolidBrush tint(Gdiplus::Color(65, 56, 189, 248));
        float eyeDx = 11.5f * s;
        float gy = headCy - 1.5f * s;
        fillEllipseCenter(g, tint, headCx - eyeDx, gy, 7.2f * s, 5.5f * s);
        fillEllipseCenter(g, tint, headCx + eyeDx, gy, 7.2f * s, 5.5f * s);
        drawEllipseCenter(g, frame, headCx - eyeDx, gy, 7.2f * s, 5.5f * s);
        drawEllipseCenter(g, frame, headCx + eyeDx, gy, 7.2f * s, 5.5f * s);
        g.DrawLine(&frame, headCx - 4.3f * s, gy - 0.5f * s, headCx + 4.3f * s, gy - 0.5f * s);
    }
}

static void drawSmoothPet(Gdiplus::Graphics& g, const PetVisualState& st, const Palette* pal,
                          float cx, float baseY, float petSize, float t) {
    float s = petSize / 84.0f;

    Gdiplus::Color cOut = gpCol(palColorOr(pal, '0', 0xFF1B2136));
    Gdiplus::Color cPri = gpCol(palColorOr(pal, '1', 0xFFE7EEFC));
    Gdiplus::Color cSec = gpCol(palColorOr(pal, '2', 0xFF9FB4DC));
    Gdiplus::Color cShd = gpCol(palColorOr(pal, '3', 0xFF223456));
    Gdiplus::Color cAcc = gpCol(palColorOr(pal, '4', 0xFF38BDF8));
    Gdiplus::Color cAlt = gpCol(palColorOr(pal, '5', 0xFFFF9E44));
    Gdiplus::Color cErr = gpCol(palColorOr(pal, '6', 0xFFF43F5E));
    Gdiplus::Color cGld = gpCol(palColorOr(pal, '7', 0xFFFACC15));

    float speed = (st.mood == "celebrate" || st.mood == "happy") ? 5.2f : (st.mood == "sleep" ? 1.4f : 2.6f);
    float breath = std::sin(t * speed);
    float bounceAmp = (st.mood == "celebrate") ? 6.0f * s : ((st.mood == "happy") ? 4.0f * s : (st.mood == "sleep" ? 0.6f * s : 2.2f * s));
    float bobY = -std::abs(breath) * bounceAmp;
    if (st.mood == "error") bobY += std::sin(t * 24.0f) * 1.2f * s;

    float sx = 1.0f + breath * (st.character == "slime" ? 0.055f : 0.025f);
    float sy = 1.0f - breath * (st.character == "slime" ? 0.055f : 0.025f);
    bool blinking = (std::fmod(t, 3.8f) > 3.62f);

    float penW = std::max(1.6f, 2.2f * s);
    Gdiplus::Pen outPen(cOut, penW);
    outPen.SetLineJoin(Gdiplus::LineJoinRound);
    outPen.SetStartCap(Gdiplus::LineCapRound);
    outPen.SetEndCap(Gdiplus::LineCapRound);

    // Ground shadow
    float shadowScale = 1.0f - std::abs(bobY) / (30.0f * s + 1.0f);
    Gdiplus::SolidBrush shadowBrush(Gdiplus::Color(85, 8, 12, 22));
    fillEllipseCenter(g, shadowBrush, cx, baseY - 3.0f * s, 26.0f * s * shadowScale, 5.5f * s * shadowScale);

    // Subtle mood aura when working
    if (st.mood == "coding" || st.mood == "terminal" || st.mood == "thinking" || st.mood == "celebrate" || st.mood == "error" || st.mood == "approval") {
        Gdiplus::Color aura = (st.mood == "error") ? cErr : ((st.mood == "celebrate") ? cGld : cAcc);
        BYTE aAlpha = static_cast<BYTE>(34 + 18 * std::sin(t * 4.0f));
        Gdiplus::SolidBrush auraBrush(Gdiplus::Color(aAlpha, aura.GetR(), aura.GetG(), aura.GetB()));
        fillEllipseCenter(g, auraBrush, cx, baseY - 32.0f * s + bobY, 34.0f * s, 30.0f * s);
    }

    float headCx = cx;
    float headCy = baseY - 40.0f * s + bobY;

    if (st.character == "slime") {
        float w = 31.0f * s * sx;
        float h = 26.0f * s * sy;
        float bottom = baseY - 4.0f * s;
        float top = bottom - h * 2.0f;
        headCy = bottom - h * 0.92f;

        Gdiplus::GraphicsPath jelly;
        jelly.StartFigure();
        jelly.AddBezier(cx - w, bottom - 7.0f * s,
                        cx - w, top + 2.0f * s,
                        cx - w * 0.55f, top - 2.0f * s,
                        cx, top);
        jelly.AddBezier(cx, top,
                        cx + w * 0.55f, top - 2.0f * s,
                        cx + w, top + 2.0f * s,
                        cx + w, bottom - 7.0f * s);
        jelly.AddBezier(cx + w, bottom - 7.0f * s,
                        cx + w, bottom + 1.5f * s,
                        cx + w * 0.45f, bottom + 1.0f * s,
                        cx, bottom + 1.0f * s);
        jelly.AddBezier(cx, bottom + 1.0f * s,
                        cx - w * 0.45f, bottom + 1.0f * s,
                        cx - w, bottom + 1.5f * s,
                        cx - w, bottom - 7.0f * s);
        jelly.CloseFigure();

        Gdiplus::LinearGradientBrush jBrush(Gdiplus::PointF(cx, top), Gdiplus::PointF(cx, bottom + 2.0f * s),
                                            lerpCol(cPri, Gdiplus::Color(255, 255, 255, 255), 0.18f), cShd);
        g.FillPath(&jBrush, &jelly);
        g.DrawPath(&outPen, &jelly);

        // Specular glossy highlight
        Gdiplus::SolidBrush spec(Gdiplus::Color(175, 255, 255, 255));
        fillEllipseCenter(g, spec, cx - 10.5f * s, top + 12.0f * s, 6.2f * s, 3.2f * s);
        fillEllipseCenter(g, spec, cx - 16.5f * s, top + 17.5f * s, 2.2f * s, 1.8f * s);

        drawChibiEyesAndMouth(g, cx, headCy + 2.0f * s, s, st.mood, blinking, cAcc, cOut, cAlt, cErr, cGld, t);
    } else if (st.character == "cat" || st.character == "fox") {
        bool isFox = (st.character == "fox");
        float wag = std::sin(t * (st.mood == "happy" || st.mood == "celebrate" ? 8.5f : 3.2f));
        float bodyY = baseY - 17.0f * s + bobY * 0.6f;

        // Fluffy animated tail
        {
            Gdiplus::GraphicsPath tail;
            float tx = cx + 17.0f * s;
            float ty = bodyY + 4.0f * s;
            float tipX = cx + (30.0f + wag * 5.0f) * s;
            float tipY = bodyY - (14.0f + std::abs(wag) * 3.0f) * s;
            tail.AddBezier(tx, ty + 3.0f * s, cx + 28.0f * s, ty + 1.0f * s, tipX + 6.0f * s, tipY + 6.0f * s, tipX, tipY);
            tail.AddBezier(tipX, tipY, tipX - 7.0f * s, tipY + 1.0f * s, cx + 22.0f * s, ty - 4.0f * s, tx - 2.0f * s, ty - 3.0f * s);
            tail.CloseFigure();
            Gdiplus::SolidBrush tBrush(cPri);
            g.FillPath(&tBrush, &tail);
            if (isFox) {
                Gdiplus::SolidBrush tipBrush(cSec);
                fillEllipseCenter(g, tipBrush, tipX - 1.5f * s, tipY + 2.5f * s, 4.2f * s, 3.6f * s);
            }
            g.DrawPath(&outPen, &tail);
        }

        // Chibi torso
        float bw = 17.0f * s * sx;
        float bh = 13.5f * s * sy;
        Gdiplus::LinearGradientBrush bGrad(Gdiplus::PointF(cx, bodyY - bh), Gdiplus::PointF(cx, bodyY + bh), cPri, lerpCol(cPri, cShd, 0.45f));
        fillEllipseCenter(g, bGrad, cx, bodyY, bw, bh);
        // Belly patch
        fillEllipseCenter(g, Gdiplus::SolidBrush(cSec), cx, bodyY + 1.5f * s, bw * 0.55f, bh * 0.68f);
        drawEllipseCenter(g, outPen, cx, bodyY, bw, bh);

        // Stubby paws
        for (int side : {-1, 1}) {
            Gdiplus::SolidBrush pBrush(isFox ? cSec : cPri);
            fillEllipseCenter(g, pBrush, cx + side * 9.5f * s, baseY - 6.5f * s + bobY * 0.3f, 4.6f * s, 3.4f * s);
            drawEllipseCenter(g, outPen, cx + side * 9.5f * s, baseY - 6.5f * s + bobY * 0.3f, 4.6f * s, 3.4f * s);
        }

        // Pointed ears (behind/top of head)
        headCy = baseY - 40.5f * s + bobY;
        float earW = (isFox ? 11.0f : 9.5f) * s;
        float earH = (isFox ? 18.0f : 15.0f) * s;
        for (int side : {-1, 1}) {
            float ex = headCx + side * 15.5f * s;
            float ey = headCy - 12.0f * s;
            Gdiplus::PointF earPts[3] = {
                {ex - side * earW * 0.45f, ey + 2.0f * s},
                {ex + side * earW * 0.42f, ey - earH},
                {ex + side * earW * 0.85f, ey + 8.0f * s},
            };
            Gdiplus::SolidBrush earFill(isFox ? cShd : cPri);
            g.FillPolygon(&earFill, earPts, 3);
            g.DrawPolygon(&outPen, earPts, 3);

            Gdiplus::PointF innerPts[3] = {
                {ex - side * earW * 0.15f, ey + 2.0f * s},
                {ex + side * earW * 0.35f, ey - earH * 0.62f},
                {ex + side * earW * 0.6f, ey + 5.0f * s},
            };
            Gdiplus::SolidBrush innerFill(isFox ? cSec : cAlt);
            g.FillPolygon(&innerFill, innerPts, 3);
        }

        // Round chibi head
        float hrX = 24.0f * s * sx;
        float hrY = 20.0f * s * sy;
        Gdiplus::LinearGradientBrush hGrad(Gdiplus::PointF(headCx, headCy - hrY), Gdiplus::PointF(headCx, headCy + hrY),
                                            lerpCol(cPri, Gdiplus::Color(255, 255, 255, 255), 0.12f), lerpCol(cPri, cShd, 0.3f));
        fillEllipseCenter(g, hGrad, headCx, headCy, hrX, hrY);

        if (isFox) {
            // Fluffy cream cheeks/muzzle patch
            Gdiplus::SolidBrush muzzle(cSec);
            fillEllipseCenter(g, muzzle, headCx - 11.0f * s, headCy + 7.5f * s, 11.5f * s, 8.8f * s);
            fillEllipseCenter(g, muzzle, headCx + 11.0f * s, headCy + 7.5f * s, 11.5f * s, 8.8f * s);
            fillEllipseCenter(g, muzzle, headCx, headCy + 9.5f * s, 11.0f * s, 7.5f * s);
        } else {
            // Cat forehead stripes + muzzle
            Gdiplus::SolidBrush stripe(cShd);
            Gdiplus::GraphicsPath stPath;
            addRoundedRectPath(stPath, headCx - 1.5f * s, headCy - hrY + 2.0f * s, 3.0f * s, 6.5f * s, 1.5f * s);
            g.FillPath(&stripe, &stPath);
            fillEllipseCenter(g, Gdiplus::SolidBrush(cSec), headCx, headCy + 8.0f * s, 9.5f * s, 6.2f * s);
        }

        drawEllipseCenter(g, outPen, headCx, headCy, hrX, hrY);

        // Cute nose
        fillEllipseCenter(g, Gdiplus::SolidBrush(cOut), headCx, headCy + 3.2f * s, 2.3f * s, 1.6f * s);

        // Whiskers for cat
        if (!isFox) {
            Gdiplus::Pen wPen(Gdiplus::Color(150, cOut.GetR(), cOut.GetG(), cOut.GetB()), std::max(1.0f, 1.2f * s));
            for (int side : {-1, 1}) {
                g.DrawLine(&wPen, headCx + side * 19.0f * s, headCy + 3.0f * s, headCx + side * 28.0f * s, headCy + 1.5f * s);
                g.DrawLine(&wPen, headCx + side * 19.0f * s, headCy + 6.5f * s, headCx + side * 28.0f * s, headCy + 7.5f * s);
            }
        }

        drawChibiEyesAndMouth(g, headCx, headCy + 1.5f * s, s, st.mood, blinking, cAcc, cOut, cAlt, cErr, cGld, t);
    } else {
        // Astro-Bot (Smooth Chibi Space Bot)
        float bodyY = baseY - 16.5f * s + bobY * 0.6f;

        // Antenna
        float antBob = std::sin(t * 4.2f) * 1.8f * s;
        headCy = baseY - 41.0f * s + bobY;
        g.DrawLine(&outPen, headCx, headCy - 19.0f * s, headCx + antBob * 0.4f, headCy - 29.0f * s);
        Gdiplus::Color antGlow = (st.mood == "error") ? cErr : ((st.mood == "celebrate") ? cGld : cAlt);
        fillEllipseCenter(g, Gdiplus::SolidBrush(Gdiplus::Color(90, antGlow.GetR(), antGlow.GetG(), antGlow.GetB())),
                          headCx + antBob * 0.4f, headCy - 30.5f * s, 6.0f * s, 6.0f * s);
        fillEllipseCenter(g, Gdiplus::SolidBrush(antGlow), headCx + antBob * 0.4f, headCy - 30.5f * s, 3.6f * s, 3.6f * s);
        drawEllipseCenter(g, outPen, headCx + antBob * 0.4f, headCy - 30.5f * s, 3.6f * s, 3.6f * s);

        // Boots
        for (int side : {-1, 1}) {
            float fx = cx + side * 8.5f * s;
            float fy = baseY - 6.5f * s + bobY * 0.25f;
            fillEllipseCenter(g, Gdiplus::SolidBrush(cSec), fx, fy, 5.2f * s, 3.5f * s);
            drawEllipseCenter(g, outPen, fx, fy, 5.2f * s, 3.5f * s);
        }

        // Rounded torso + chest core
        Gdiplus::GraphicsPath bodyPath;
        float bw = 30.0f * s * sx;
        float bh = 23.0f * s * sy;
        addRoundedRectPath(bodyPath, cx - bw * 0.5f, bodyY - bh * 0.5f, bw, bh, 10.0f * s);
        Gdiplus::LinearGradientBrush bodyGrad(Gdiplus::PointF(cx, bodyY - bh * 0.5f), Gdiplus::PointF(cx, bodyY + bh * 0.5f), cPri, cSec);
        g.FillPath(&bodyGrad, &bodyPath);
        g.DrawPath(&outPen, &bodyPath);
        fillEllipseCenter(g, Gdiplus::SolidBrush(cAcc), cx, bodyY + 1.0f * s, 4.8f * s, 4.8f * s);
        fillEllipseCenter(g, Gdiplus::SolidBrush(Gdiplus::Color(180, 255, 255, 255)), cx - 1.5f * s, bodyY - 0.5f * s, 1.5f * s, 1.5f * s);

        // Floating cute arms
        for (int side : {-1, 1}) {
            float wave = (st.mood == "celebrate" || st.mood == "happy") ? -5.0f * s - std::abs(std::sin(t * 7.0f)) * 5.0f * s : std::sin(t * 2.5f) * 1.5f * s;
            float ax = cx + side * 19.5f * s;
            float ay = bodyY - 1.0f * s + wave;
            fillEllipseCenter(g, Gdiplus::SolidBrush(cSec), ax, ay, 4.5f * s, 6.2f * s);
            drawEllipseCenter(g, outPen, ax, ay, 4.5f * s, 6.2f * s);
        }

        // Rounded Chibi Helmet
        float hw = 48.0f * s * sx;
        float hh = 39.0f * s * sy;
        Gdiplus::GraphicsPath helmPath;
        addRoundedRectPath(helmPath, headCx - hw * 0.5f, headCy - hh * 0.5f, hw, hh, 16.0f * s);
        Gdiplus::LinearGradientBrush helmGrad(Gdiplus::PointF(headCx, headCy - hh * 0.5f), Gdiplus::PointF(headCx, headCy + hh * 0.5f),
                                            lerpCol(cPri, Gdiplus::Color(255, 255, 255, 255), 0.25f), cSec);
        g.FillPath(&helmGrad, &helmPath);
        g.DrawPath(&outPen, &helmPath);

        // Dark Visor Screen
        float vw = 37.0f * s * sx;
        float vh = 25.0f * s * sy;
        Gdiplus::GraphicsPath visorPath;
        addRoundedRectPath(visorPath, headCx - vw * 0.5f, headCy - vh * 0.46f, vw, vh, 10.5f * s);
        Gdiplus::LinearGradientBrush visorGrad(Gdiplus::PointF(headCx, headCy - vh * 0.5f), Gdiplus::PointF(headCx, headCy + vh * 0.5f),
                                             cShd, lerpCol(cShd, cOut, 0.65f));
        g.FillPath(&visorGrad, &visorPath);
        g.DrawPath(&outPen, &visorPath);

        // Glass sheen on visor
        Gdiplus::SolidBrush sheen(Gdiplus::Color(55, 255, 255, 255));
        fillEllipseCenter(g, sheen, headCx - 8.5f * s, headCy - 7.0f * s, 6.0f * s, 2.5f * s);

        drawChibiEyesAndMouth(g, headCx, headCy + 1.5f * s, s * 0.92f, st.mood, blinking, cAcc, cOut, cAlt, cErr, cGld, t, true);
    }

    // Accessory + Mood Particles
    drawSmoothAccessory(g, st.accessory, headCx, headCy, s, t);
    drawMoodParticles(g, headCx, headCy - 24.0f * s, s, st.mood, t, cAcc, cGld, cErr, cAlt);
}

static void drawPixelPet(Gdiplus::Graphics& g, const PetVisualState& st, const CharacterSprites* cs, const Palette* pal,
                         float cx, float baseY, float petSize) {
    if (!cs || !pal) return;
    const std::vector<std::vector<std::string>>* frames = nullptr;
    if (cs->states.count(st.mood)) frames = &cs->states.at(st.mood);
    else if (cs->states.count("idle")) frames = &cs->states.at("idle");
    if (!frames || frames->empty()) return;

    const auto& grid = (*frames)[g_animFrame % frames->size()];
    float cell = petSize / 16.0f;
    float ox = cx - petSize * 0.5f;
    float bob = (g_animFrame % 2 == 1 && st.mood != "sleep") ? -3.0f * (petSize / 96.0f) : 0.0f;
    float oy = (baseY - petSize) + bob;

    g.SetSmoothingMode(Gdiplus::SmoothingModeNone);
    g.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHalf);

    Gdiplus::SolidBrush shadowBrush(Gdiplus::Color(95, 0, 0, 0));
    g.FillRectangle(&shadowBrush, ox + petSize * 0.16f, baseY - 5.0f, petSize * 0.68f, 5.0f);

    for (int py = 0; py < static_cast<int>(grid.size()); ++py) {
        const std::string& row = grid[py];
        for (int px = 0; px < static_cast<int>(row.size()); ++px) {
            unsigned char ch = static_cast<unsigned char>(row[px]);
            if (ch == '.' || !pal->hasColor[ch]) continue;
            Gdiplus::SolidBrush b(gpCol(pal->colors[ch], 255));
            g.FillRectangle(&b, ox + px * cell, oy + py * cell, cell + 0.35f, cell + 0.35f);
        }
    }

    if (g_accessories.count(st.accessory)) {
        const auto& acc = g_accessories.at(st.accessory);
        for (int py = 0; py < static_cast<int>(acc.grid.size()); ++py) {
            const std::string& row = acc.grid[py];
            for (int px = 0; px < static_cast<int>(row.size()); ++px) {
                unsigned char ch = static_cast<unsigned char>(row[px]);
                if (ch == '.' || !acc.hasColor[ch]) continue;
                Gdiplus::SolidBrush b(gpCol(acc.colors[ch], 255));
                g.FillRectangle(&b, ox + px * cell, oy + py * cell, cell + 0.35f, cell + 0.35f);
            }
        }
    }

    g.SetSmoothingMode(Gdiplus::SmoothingModeHighQuality);
    g.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHighQuality);
}

static void renderOverlayFrame() {
    if (!g_hwnd || !IsWindowVisible(g_hwnd)) return;

    PetVisualState st;
    EnterCriticalSection(&g_cs);
    st = g_state;
    LeaveCriticalSection(&g_cs);

    int targetW = g_winW;
    int targetH = g_winH;
    computeWindowDims(st.petScale, g_dpiScale, targetW, targetH);
    g_winW = targetW;
    g_winH = targetH;

    HDC screenDc = GetDC(nullptr);
    HDC memDc = CreateCompatibleDC(screenDc);
    if (!ensureDibBuffer(screenDc, targetW, targetH)) {
        DeleteDC(memDc);
        ReleaseDC(nullptr, screenDc);
        return;
    }

    std::memset(g_dibBits, 0, static_cast<size_t>(targetW) * targetH * 4);

    {
        Gdiplus::Bitmap bmp(targetW, targetH, targetW * 4, PixelFormat32bppPARGB, static_cast<BYTE*>(g_dibBits));
        Gdiplus::Graphics g(&bmp);
        g.SetSmoothingMode(Gdiplus::SmoothingModeHighQuality);
        g.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHighQuality);
        g.SetTextRenderingHint(Gdiplus::TextRenderingHintAntiAliasGridFit);

        const CharacterSprites* cs = nullptr;
        if (g_chars.count(st.character)) cs = &g_chars[st.character];
        else if (!g_chars.empty()) cs = &g_chars.begin()->second;

        const Palette* pal = nullptr;
        if (cs && !cs->palettes.empty()) {
            pal = &cs->palettes[0];
            for (const auto& p : cs->palettes) {
                if (p.id == st.palette) { pal = &p; break; }
            }
        }

        float petSize = 84.0f * clampScale(st.petScale) * g_dpiScale;
        float cx = static_cast<float>(targetW) * 0.5f;
        float baseY = static_cast<float>(targetH) - 10.0f * g_dpiScale;

        if (st.renderStyle == "pixel") {
            drawPixelPet(g, st, cs, pal, cx, baseY, 96.0f * clampScale(st.petScale) * g_dpiScale);
        } else {
            drawSmoothPet(g, st, pal, cx, baseY, petSize, g_animTime);
        }

        std::string displayText;
        bool isPeek = false;
        if (!st.bubbleText.empty()) {
            displayText = st.bubbleText;
        } else if (g_hovering && !st.lastCompleted.empty()) {
            displayText = st.lastCompleted;
            isPeek = true;
        }
        if (!displayText.empty()) {
            drawSmartBubble(g, utf8ToWide(displayText), st.mood, isPeek, st.taskActive, targetW,
                            static_cast<float>(BUBBLE_ZONE_H) * g_dpiScale - 4.0f * g_dpiScale, g_dpiScale);
        }
    }

    HGDIOBJ oldBmp = SelectObject(memDc, g_dibBmp);
    POINT ptSrc{0, 0};
    SIZE szWin{targetW, targetH};
    BLENDFUNCTION bf{AC_SRC_OVER, 0, 255, AC_SRC_ALPHA};
    UpdateLayeredWindow(g_hwnd, screenDc, nullptr, &szWin, memDc, &ptSrc, 0, &bf, ULW_ALPHA);

    SelectObject(memDc, oldBmp);
    DeleteDC(memDc);
    ReleaseDC(nullptr, screenDc);
}

// ---------------- Context Menu & Window Proc ----------------

static void applyLocalScaleChange(HWND hwnd, float newScale) {
    float clamped = clampScale(std::round(newScale * 100.0f) / 100.0f);
    EnterCriticalSection(&g_cs);
    g_state.petScale = clamped;
    LeaveCriticalSection(&g_cs);

    computeWindowDims(clamped, g_dpiScale, g_winW, g_winH);
    g_lastPlacedX = INT_MIN;
    syncWithAntigravityWindow(hwnd);
    renderOverlayFrame();

    char body[96];
    std::snprintf(body, sizeof(body), "{\"action\":\"set_scale\",\"scale\":%.2f}", clamped);
    sendInteractAsync(body);
}

static void showQuickMenu(HWND hwnd) {
    PetVisualState st;
    EnterCriticalSection(&g_cs);
    st = g_state;
    LeaveCriticalSection(&g_cs);

    bool isEn = (st.language == "en");
    HMENU menu = CreatePopupMenu();
    AppendMenuW(menu, MF_STRING, CMD_PET, isEn ? L"Pet (Elus)" : L"Elus Pet");
    AppendMenuW(menu, MF_STRING, CMD_SNACK, isEn ? L"Feed Snack" : L"Beri Snack");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);

    HMENU styleMenu = CreatePopupMenu();
    AppendMenuW(styleMenu, MF_STRING | (st.renderStyle != "pixel" ? MF_CHECKED : 0), CMD_STYLE_SMOOTH, L"Smooth Chibi");
    AppendMenuW(styleMenu, MF_STRING | (st.renderStyle == "pixel" ? MF_CHECKED : 0), CMD_STYLE_PIXEL, L"8-bit Pixel");
    AppendMenuW(menu, MF_POPUP, reinterpret_cast<UINT_PTR>(styleMenu), isEn ? L"Visual Style" : L"Gaya Visual");

    HMENU sizeMenu = CreatePopupMenu();
    int pct = static_cast<int>(std::round(st.petScale * 100.0f));
    AppendMenuW(sizeMenu, MF_STRING | (pct <= 82 ? MF_CHECKED : 0), CMD_SIZE_S, L"S (75%)");
    AppendMenuW(sizeMenu, MF_STRING | (pct > 82 && pct <= 115 ? MF_CHECKED : 0), CMD_SIZE_M, L"M (100%)");
    AppendMenuW(sizeMenu, MF_STRING | (pct > 115 && pct <= 155 ? MF_CHECKED : 0), CMD_SIZE_L, L"L (135%)");
    AppendMenuW(sizeMenu, MF_STRING | (pct > 155 ? MF_CHECKED : 0), CMD_SIZE_XL, L"XL (175%)");
    AppendMenuW(menu, MF_POPUP, reinterpret_cast<UINT_PTR>(sizeMenu), isEn ? L"Size (Ctrl+Scroll)" : L"Ukuran (Ctrl+Scroll)");

    HMENU charMenu = CreatePopupMenu();
    AppendMenuW(charMenu, MF_STRING | (st.character == "astro" ? MF_CHECKED : 0), CMD_CHAR_ASTRO, L"Astro-Bot");
    AppendMenuW(charMenu, MF_STRING | (st.character == "cat" ? MF_CHECKED : 0), CMD_CHAR_CAT, isEn ? L"Kitten" : L"Kucing");
    AppendMenuW(charMenu, MF_STRING | (st.character == "slime" ? MF_CHECKED : 0), CMD_CHAR_SLIME, L"Slime");
    AppendMenuW(charMenu, MF_STRING | (st.character == "fox" ? MF_CHECKED : 0), CMD_CHAR_FOX, L"Fox Shiba");
    AppendMenuW(menu, MF_POPUP, reinterpret_cast<UINT_PTR>(charMenu), isEn ? L"Character" : L"Karakter");

    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING | (st.muted ? 0 : MF_CHECKED), CMD_MUTE_TOGGLE, isEn ? L"Audio SFX" : L"Suara SFX");
    UINT dockFlags = MF_STRING | (g_standalone ? MF_CHECKED : 0) | (g_cliStandalone ? MF_GRAYED : 0);
    AppendMenuW(menu, dockFlags, CMD_DOCK_MODE_TOGGLE, isEn ? L"Always-On-Top (Standalone)" : L"Selalu di Atas (Standalone)");
    AppendMenuW(menu, MF_STRING, CMD_RESET_POS, isEn ? L"Reset Corner Position" : L"Reset Posisi Pojok");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING, CMD_EXIT, isEn ? L"Close Overlay" : L"Tutup Overlay");

    POINT pt{};
    GetCursorPos(&pt);
    g_menuOpen = true;
    SetForegroundWindow(hwnd);
    TrackPopupMenu(menu, TPM_RIGHTBUTTON | TPM_BOTTOMALIGN, pt.x, pt.y, 0, hwnd, nullptr);
    g_menuOpen = false;
    DestroyMenu(menu);
}

static LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    switch (msg) {
        case WM_CREATE: {
            g_lastAnimTick = GetTickCount64();
            updateAnimTimer(hwnd);
            SetTimer(hwnd, TIMER_DOCK, 100, nullptr);
            return 0;
        }
        case WM_TIMER: {
            if (wParam == TIMER_ANIM) {
                if (!IsWindowVisible(hwnd)) {
                    updateAnimTimer(hwnd);
                    return 0;
                }
                ULONGLONG now = GetTickCount64();
                float dt = (g_lastAnimTick > 0 && now >= g_lastAnimTick)
                    ? static_cast<float>(now - g_lastAnimTick) / 1000.0f
                    : 0.04f;
                if (dt > 0.5f) dt = 0.5f;
                g_lastAnimTick = now;
                g_animTime += dt;
                if (g_animTime > 3600.0f) g_animTime = std::fmod(g_animTime, 3600.0f);
                g_animFrame = static_cast<int>(g_animTime / 0.42f) % 2;
                renderOverlayFrame();
            } else if (wParam == TIMER_DOCK) {
                syncWithAntigravityWindow(hwnd);
            }
            return 0;
        }
        case WM_STATE_UPDATE: {
            PetVisualState st;
            EnterCriticalSection(&g_cs);
            st = g_state;
            LeaveCriticalSection(&g_cs);

            int nextW = g_winW;
            int nextH = g_winH;
            computeWindowDims(st.petScale, g_dpiScale, nextW, nextH);
            bool sizeChanged = (nextW != g_winW || nextH != g_winH);
            g_winW = nextW;
            g_winH = nextH;

            bool nextStandalone = g_cliStandalone || (st.overlayDockMode == "standalone");
            bool modeChanged = (nextStandalone != g_standalone);
            if (modeChanged) {
                g_standalone = nextStandalone;
            }

            if (!g_offsetLoaded || sizeChanged || modeChanged) {
                if (!g_offsetLoaded || sizeChanged) {
                    g_offsetLoaded = true;
                    g_offsetX = st.offsetX;
                    g_offsetY = st.offsetY;
                }
                g_lastPlacedX = INT_MIN;
                syncWithAntigravityWindow(hwnd);
            }
            if (g_lastPlayedSfxSeq < 0) {
                g_lastPlayedSfxSeq = st.sfxSeq;
            } else if (!st.muted && st.sfxTarget == "overlay" && st.sfxSeq > g_lastPlayedSfxSeq) {
                g_lastPlayedSfxSeq = st.sfxSeq;
                play8BitSfx(st.sfxType);
            } else if (st.sfxSeq > g_lastPlayedSfxSeq) {
                g_lastPlayedSfxSeq = st.sfxSeq;
            }
            updateAnimTimer(hwnd);
            renderOverlayFrame();
            return 0;
        }
        case WM_MOUSEACTIVATE: {
            return MA_NOACTIVATE;
        }
        case WM_MOUSEWHEEL: {
            if (GET_KEYSTATE_WPARAM(wParam) & MK_CONTROL) {
                short delta = GET_WHEEL_DELTA_WPARAM(wParam);
                PetVisualState st;
                EnterCriticalSection(&g_cs);
                st = g_state;
                LeaveCriticalSection(&g_cs);
                float next = st.petScale + (delta > 0 ? 0.10f : -0.10f);
                applyLocalScaleChange(hwnd, next);
                return 0;
            }
            break;
        }
        case WM_LBUTTONDOWN: {
            g_dragging = true;
            g_dragMoved = false;
            GetCursorPos(&g_dragStartScreen);
            RECT r{};
            GetWindowRect(hwnd, &r);
            g_winStartPos = {r.left, r.top};
            SetCapture(hwnd);
            return 0;
        }
        case WM_MOUSEMOVE: {
            if (!g_trackingMouse) {
                TRACKMOUSEEVENT tme{};
                tme.cbSize = sizeof(tme);
                tme.dwFlags = TME_LEAVE;
                tme.hwndTrack = hwnd;
                if (TrackMouseEvent(&tme)) g_trackingMouse = true;
            }
            if (!g_hovering) {
                g_hovering = true;
                renderOverlayFrame();
            }
            if (g_dragging) {
                POINT pt{};
                GetCursorPos(&pt);
                int dx = pt.x - g_dragStartScreen.x;
                int dy = pt.y - g_dragStartScreen.y;
                if (std::abs(dx) > 4 || std::abs(dy) > 4) g_dragMoved = true;
                if (g_dragMoved) {
                    SetWindowPos(hwnd, HWND_TOPMOST, g_winStartPos.x + dx, g_winStartPos.y + dy, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE);
                }
            }
            return 0;
        }
        case WM_MOUSELEAVE: {
            g_trackingMouse = false;
            if (g_hovering) {
                g_hovering = false;
                renderOverlayFrame();
            }
            return 0;
        }
        case WM_LBUTTONUP: {
            if (g_dragging) {
                ReleaseCapture();
                g_dragging = false;
                if (g_dragMoved) {
                    RECT r{};
                    GetWindowRect(hwnd, &r);
                    RECT anchor{};
                    bool hasAnchor = false;
                    if (g_standalone) {
                        hasAnchor = SystemParametersInfoW(SPI_GETWORKAREA, 0, &anchor, 0) != FALSE;
                    } else if (g_lastAgyHwnd && IsWindow(g_lastAgyHwnd)) {
                        hasAnchor = GetWindowRect(g_lastAgyHwnd, &anchor) != FALSE;
                    }
                    if (hasAnchor) {
                        int physOffX = r.left - (anchor.right - g_winW);
                        int physOffY = r.top - (anchor.bottom - g_winH);
                        g_offsetX = static_cast<int>(std::round(static_cast<float>(physOffX) / g_dpiScale));
                        g_offsetY = static_cast<int>(std::round(static_cast<float>(physOffY) / g_dpiScale));
                        g_lastPlacedX = r.left;
                        g_lastPlacedY = r.top;
                        char body[128];
                        std::snprintf(body, sizeof(body), "{\"action\":\"save_offset\",\"dx\":%d,\"dy\":%d}", g_offsetX, g_offsetY);
                        sendInteractAsync(body);
                    }
                } else {
                    sendInteractAsync("{\"action\":\"pet\"}");
                }
            }
            return 0;
        }
        case WM_RBUTTONUP: {
            showQuickMenu(hwnd);
            return 0;
        }
        case WM_COMMAND: {
            switch (LOWORD(wParam)) {
                case CMD_PET: sendInteractAsync("{\"action\":\"pet\"}"); break;
                case CMD_SNACK: sendInteractAsync("{\"action\":\"snack\"}"); break;
                case CMD_STYLE_SMOOTH: sendInteractAsync("{\"action\":\"set_render_style\",\"style\":\"smooth\"}"); break;
                case CMD_STYLE_PIXEL: sendInteractAsync("{\"action\":\"set_render_style\",\"style\":\"pixel\"}"); break;
                case CMD_SIZE_S: applyLocalScaleChange(hwnd, 0.75f); break;
                case CMD_SIZE_M: applyLocalScaleChange(hwnd, 1.00f); break;
                case CMD_SIZE_L: applyLocalScaleChange(hwnd, 1.35f); break;
                case CMD_SIZE_XL: applyLocalScaleChange(hwnd, 1.75f); break;
                case CMD_CHAR_ASTRO: sendInteractAsync("{\"action\":\"set_character\",\"character\":\"astro\"}"); break;
                case CMD_CHAR_CAT: sendInteractAsync("{\"action\":\"set_character\",\"character\":\"cat\"}"); break;
                case CMD_CHAR_SLIME: sendInteractAsync("{\"action\":\"set_character\",\"character\":\"slime\"}"); break;
                case CMD_CHAR_FOX: sendInteractAsync("{\"action\":\"set_character\",\"character\":\"fox\"}"); break;
                case CMD_MUTE_TOGGLE: sendInteractAsync("{\"action\":\"set_muted\"}"); break;
                case CMD_DOCK_MODE_TOGGLE:
                    if (!g_cliStandalone) sendInteractAsync("{\"action\":\"set_overlay_dock_mode\"}");
                    break;
                case CMD_RESET_POS:
                    g_offsetX = -18;
                    g_offsetY = -12;
                    g_lastPlacedX = INT_MIN;
                    syncWithAntigravityWindow(hwnd);
                    sendInteractAsync("{\"action\":\"reset_offset\"}");
                    break;
                case CMD_EXIT:
                    sendInteractAsync("{\"action\":\"overlay_closed\"}");
                    DestroyWindow(hwnd);
                    break;
            }
            return 0;
        }
        case WM_DPICHANGED_MSG: {
            UINT newDpi = LOWORD(wParam);
            if (newDpi > 0) {
                g_dpiScale = clampDpiScale(static_cast<float>(newDpi) / 96.0f);
                PetVisualState st;
                EnterCriticalSection(&g_cs);
                st = g_state;
                LeaveCriticalSection(&g_cs);
                computeWindowDims(st.petScale, g_dpiScale, g_winW, g_winH);
                g_lastPlacedX = INT_MIN;
                syncWithAntigravityWindow(hwnd);
                renderOverlayFrame();
            }
            return 0;
        }
        case WM_CLOSE: {
            DestroyWindow(hwnd);
            return 0;
        }
        case WM_DESTROY: {
            if (g_animIntervalMs != 0) {
                KillTimer(hwnd, TIMER_ANIM);
                g_animIntervalMs = 0;
            }
            KillTimer(hwnd, TIMER_DOCK);
            if (g_dibBmp) {
                DeleteObject(g_dibBmp);
                g_dibBmp = nullptr;
                g_dibBits = nullptr;
            }
            PostQuitMessage(0);
            return 0;
        }
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

int WINAPI wWinMain(HINSTANCE hInst, HINSTANCE, PWSTR, int) {
    HANDLE hMutex = CreateMutexW(nullptr, TRUE, L"Local\\AntigravityPetOverlayMutex");
    if (hMutex && GetLastError() == ERROR_ALREADY_EXISTS) {
        CloseHandle(hMutex);
        return 0;
    }

    enableDpiAwareness();

    Gdiplus::GdiplusStartupInput gdiInput;
    ULONG_PTR gdiToken = 0;
    Gdiplus::GdiplusStartup(&gdiToken, &gdiInput, nullptr);

    int argc = 0;
    LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    bool portSet = false;
    for (int i = 1; i < argc; ++i) {
        std::wstring a = argv[i];
        if (a == L"--port" && i + 1 < argc) {
            g_port = _wtoi(argv[++i]);
            portSet = true;
        } else if (a == L"--sprites" && i + 1 < argc) {
            g_spritesPath = wideToUtf8(argv[++i]);
        } else if (a == L"--standalone") {
            g_cliStandalone = true;
            g_standalone = true;
        }
    }
    if (argv) LocalFree(argv);

    int diskPort = 48765;
    std::string diskToken;
    readBridgeConfigFromDisk(diskPort, diskToken);
    if (!portSet) g_port = diskPort;

    wchar_t tokBuf[512]{};
    DWORD tokLen = GetEnvironmentVariableW(L"ANTIGRAVITY_PET_TOKEN", tokBuf, 512);
    if (tokLen > 0 && tokLen < 512) {
        g_token = wideToUtf8(std::wstring(tokBuf, tokLen));
    } else {
        g_token = diskToken;
    }

    if (g_spritesPath.empty()) {
        wchar_t exePath[MAX_PATH]{};
        GetModuleFileNameW(nullptr, exePath, MAX_PATH);
        std::wstring dir(exePath);
        size_t pos = dir.find_last_of(L"\\/");
        if (pos != std::wstring::npos) dir.resize(pos);
        std::wstring candidate = dir + L"\\..\\shared\\pet-sprites.json";
        g_spritesPath = wideToUtf8(candidate);
    }

    loadSpritesFile(g_spritesPath);
    g_dpiScale = queryWindowDpiScale(nullptr);
    computeWindowDims(1.0f, g_dpiScale, g_winW, g_winH);

    InitializeCriticalSection(&g_cs);
    g_stopEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);

    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = WndProc;
    wc.hInstance = hInst;
    wc.hCursor = LoadCursorW(nullptr, IDC_HAND);
    wc.lpszClassName = L"AntigravityPetOverlayClass";
    RegisterClassExW(&wc);

    g_hwnd = CreateWindowExW(
        WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
        wc.lpszClassName,
        L"Antigravity Pet",
        WS_POPUP,
        0, 0, g_winW, g_winH,
        nullptr, nullptr, hInst, nullptr
    );

    if (!g_hwnd) {
        Gdiplus::GdiplusShutdown(gdiToken);
        return 1;
    }

    syncWithAntigravityWindow(g_hwnd);

    g_sseThread = CreateThread(nullptr, 0, sseThreadProc, nullptr, 0, nullptr);

    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    SetEvent(g_stopEvent);
    if (g_sseThread) {
        WaitForSingleObject(g_sseThread, 1500);
        CloseHandle(g_sseThread);
    }
    if (g_stopEvent) CloseHandle(g_stopEvent);
    DeleteCriticalSection(&g_cs);
    Gdiplus::GdiplusShutdown(gdiToken);
    if (hMutex) CloseHandle(hMutex);
    return 0;
}
