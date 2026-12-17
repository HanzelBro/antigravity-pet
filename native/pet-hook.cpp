#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <winhttp.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

static std::string readStdinBounded(size_t maxBytes) {
    std::string out;
    char buf[4096];
    while (out.size() < maxBytes) {
        size_t n = std::fread(buf, 1, sizeof(buf), stdin);
        if (n == 0) break;
        size_t take = (out.size() + n > maxBytes) ? (maxBytes - out.size()) : n;
        out.append(buf, take);
    }
    return out;
}

static std::string getEnvStr(const char* name) {
    DWORD len = GetEnvironmentVariableA(name, nullptr, 0);
    if (len == 0) return {};
    std::string buf(len, '\0');
    DWORD got = GetEnvironmentVariableA(name, &buf[0], len);
    if (got > 0 && got < len) {
        buf.resize(got);
        return buf;
    }
    return {};
}

struct BridgeConfig {
    int port = 48765;
    std::string token;
};

static BridgeConfig readBridgeConfig() {
    BridgeConfig cfg;
    std::string path;
    std::string pluginData = getEnvStr("PLUGIN_DATA");
    if (!pluginData.empty()) {
        path = pluginData + "\\bridge.json";
    } else {
        std::string profile = getEnvStr("USERPROFILE");
        if (!profile.empty()) {
            path = profile + "\\.gemini\\antigravity\\plugin-data\\antigravity-pet\\bridge.json";
        }
    }
    if (path.empty()) return cfg;

    FILE* fp = std::fopen(path.c_str(), "rb");
    if (!fp) return cfg;
    char buf[2048];
    size_t n = std::fread(buf, 1, sizeof(buf) - 1, fp);
    std::fclose(fp);
    buf[n] = '\0';

    if (const char* p = std::strstr(buf, "\"port\"")) {
        p += 6;
        while (*p && (*p == ' ' || *p == '\t' || *p == ':')) ++p;
        int port = std::atoi(p);
        if (port > 0 && port <= 65535) cfg.port = port;
    }
    if (const char* t = std::strstr(buf, "\"token\"")) {
        t += 7;
        while (*t && (*t == ' ' || *t == '\t' || *t == ':')) ++t;
        if (*t == '"') {
            ++t;
            const char* end = std::strchr(t, '"');
            if (end && end > t && (end - t) <= 256) {
                cfg.token.assign(t, static_cast<size_t>(end - t));
            }
        }
    }
    return cfg;
}

static std::wstring utf8ToWide(const std::string& s) {
    if (s.empty()) return {};
    int len = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
    if (len <= 0) return {};
    std::wstring w(len, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), &w[0], len);
    return w;
}

static void postHookPayload(const BridgeConfig& cfg, const std::string& jsonBody) {
    if (jsonBody.empty()) return;

    HINTERNET hSession = WinHttpOpen(
        L"AntigravityPetHook/1.0",
        WINHTTP_ACCESS_TYPE_NO_PROXY,
        WINHTTP_NO_PROXY_NAME,
        WINHTTP_NO_PROXY_BYPASS,
        0
    );
    if (!hSession) return;

    WinHttpSetTimeouts(hSession, 150, 150, 200, 250);

    HINTERNET hConnect = WinHttpConnect(
        hSession,
        L"127.0.0.1",
        static_cast<INTERNET_PORT>(cfg.port),
        0
    );
    if (hConnect) {
        HINTERNET hRequest = WinHttpOpenRequest(
            hConnect,
            L"POST",
            L"/event",
            nullptr,
            WINHTTP_NO_REFERER,
            WINHTTP_DEFAULT_ACCEPT_TYPES,
            0
        );
        if (hRequest) {
            std::wstring headers = L"Content-Type: application/json; charset=utf-8\r\n";
            if (!cfg.token.empty()) {
                headers += L"Authorization: Bearer " + utf8ToWide(cfg.token) + L"\r\n";
            }
            if (WinHttpSendRequest(
                    hRequest,
                    headers.c_str(),
                    static_cast<DWORD>(-1L),
                    const_cast<char*>(jsonBody.data()),
                    static_cast<DWORD>(jsonBody.size()),
                    static_cast<DWORD>(jsonBody.size()),
                    0)) {
                WinHttpReceiveResponse(hRequest, nullptr);
            }
            WinHttpCloseHandle(hRequest);
        }
        WinHttpCloseHandle(hConnect);
    }
    WinHttpCloseHandle(hSession);
}

int main() {
    std::string payload = readStdinBounded(262144);
    BridgeConfig cfg = readBridgeConfig();
    postHookPayload(cfg, payload);
    std::fwrite("{}\n", 1, 3, stdout);
    std::fflush(stdout);
    return 0;
}
