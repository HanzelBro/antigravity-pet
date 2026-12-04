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

static int readBridgePort() {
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
    if (path.empty()) return 48765;

    FILE* fp = std::fopen(path.c_str(), "rb");
    if (!fp) return 48765;
    char buf[1024];
    size_t n = std::fread(buf, 1, sizeof(buf) - 1, fp);
    std::fclose(fp);
    buf[n] = '\0';

    const char* p = std::strstr(buf, "\"port\"");
    if (!p) return 48765;
    p += 6;
    while (*p && (*p == ' ' || *p == '\t' || *p == ':')) ++p;
    int port = std::atoi(p);
    return (port > 0 && port <= 65535) ? port : 48765;
}

static void postHookPayload(int port, const std::string& jsonBody) {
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
        static_cast<INTERNET_PORT>(port),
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
            const wchar_t* headers = L"Content-Type: application/json; charset=utf-8\r\n";
            if (WinHttpSendRequest(
                    hRequest,
                    headers,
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
    int port = readBridgePort();
    postHookPayload(port, payload);
    std::fwrite("{}\n", 1, 3, stdout);
    std::fflush(stdout);
    return 0;
}
