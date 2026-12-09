#pragma once

#include <atomic>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>

#include "pos/Common.hpp"
#include "pos/ipc/BoundedQueue.hpp"

namespace pos::ipc {

/** A decoded request envelope. */
struct Request {
    std::string requestId;
    std::string method;
    int protocolVersion = 0;
    Timestamp timestamp = 0;
    Json payload = Json::object();

    /** Present when the caller supplied one; enables replay of the original result. */
    std::string idempotencyKey;

    /**
     * Set when the frame carries an `actor` envelope field: the call is made on
     * behalf of a staff member signed in on another PC (a LAN terminal), not by
     * whoever is signed in on this one. Only Electron main builds envelopes, so
     * a screen cannot claim to be someone else. Empty userId = nobody yet
     * (the terminal's own PIN login).
     */
    bool scoped = false;
    std::string actorUserId;

    /**
     * The PC the call was made at (envelope `terminal`: {id, name}), so a
     * payment can be credited to the sales point's own kassa. Electron main
     * stamps every frame, a LAN host passes the terminal's own one through.
     */
    std::string terminalId;
    std::string terminalName;

    /** When the reader queued it (monotonic ms): how long it waited for the worker is logged. */
    std::int64_t enqueuedAtMs = 0;

    /**
     * Not a request: work handed back to the worker thread, which alone touches
     * the database (the result of a print sent on a printer lane).
     */
    std::function<void()> task;
};

using Handler = std::function<Json(const Request&)>;

/** Swaps in a scoped request's own session; returns what puts the old one back. */
using RequestScope = std::function<std::function<void()>(const Request&)>;

/**
 * Newline-delimited JSON server over stdin/stdout.
 *
 * Thread layout:
 *   - reader  : owns stdin, splits frames, enqueues work (the run() thread)
 *   - worker  : executes handlers; sole owner of the database connection
 *   - writer  : owns stdout, one fwrite + fflush per message
 *
 * A single writer thread means responses can never interleave, so no output
 * mutex is needed and partial frames are impossible.
 */
class StdioServer {
public:
    StdioServer();
    ~StdioServer();

    StdioServer(const StdioServer&) = delete;
    StdioServer& operator=(const StdioServer&) = delete;

    /**
     * Switches stdin/stdout/stderr to binary mode and enlarges the stdout buffer.
     *
     * Must be the very first thing main() does. Without O_BINARY the Windows CRT
     * translates every \n into \r\n, which corrupts NDJSON framing.
     */
    static void configureBinaryStdio();

    void registerHandler(std::string method, Handler handler);

    void setRequestScope(RequestScope scope) { scope_ = std::move(scope); }
    void setRequestFilter(std::function<void(Request&)> before, std::function<void(const Request&, Json&)> after) {
        requestFilter_ = std::move(before); responseFilter_ = std::move(after);
    }

    /** The terminal of the call being handled right now ("" when none was sent). */
    const std::string& currentTerminalId() const { return currentTerminalId_; }
    const std::string& currentTerminalName() const { return currentTerminalName_; }

    /**
     * Runs a registered handler synchronously and returns its payload.
     * Intended for unit tests; production traffic goes through the worker queue.
     */
    Json callHandler(const Request& request);

    /** Queues an unsolicited event frame (no requestId). Thread-safe. */
    void emitEvent(std::string_view event, Json payload);

    /** Announces readiness. Always the first frame written to stdout. */
    void emitReady(const std::string& version);

    /**
     * Starts the writer and worker threads. Idempotent.
     *
     * Called before bootstrap so startup progress events reach the splash
     * screen as they happen rather than arriving in one burst at the end.
     */
    void start();

    /** Runs the read loop until stdin reaches EOF. Blocks. */
    void run();

    void requestStop();

    /**
     * Inline mode for embedders without threads (the WebAssembly build behind
     * the possistem.az demo): start() spawns nothing and every frame is handled
     * on the caller's thread by processFrame().
     */
    void useInlineMode() { started_.store(true); }

    /**
     * Handles one request frame synchronously and returns every frame produced
     * since the last call - events first queued (e.g. startup stages), then the
     * response - in order, without trailing newlines.
     */
    std::vector<std::string> processFrame(const std::string& line);

    /** Frames queued outside a request (startup stages, core.ready). */
    std::vector<std::string> drainOutbound();

    /** Invoked after the queues drain, before the process exits. */
    void onShutdown(std::function<void()> hook) { shutdownHook_ = std::move(hook); }

    std::size_t handledCount() const { return handled_.load(); }

    /** Tests: frames go here instead of stdout, and lines are fed in without stdin. */
    void setOutputSink(std::function<void(const std::string&)> sink) { sink_ = std::move(sink); }
    void receiveLine(const std::string& line) { handleLine(line); }

    /** True when handlers run on the worker thread (production), false in tests and the WASM demo. */
    bool threaded() const { return workerThread_.joinable(); }

    /** Runs task on the worker thread, after what is already queued. Thread-safe. */
    bool post(std::function<void()> task);

    /**
     * Slow device I/O off the worker thread, so a printer can never hold up a
     * sale, a ping or a login. `io` runs on the lane named `lane` (one job at a
     * time per lane, lanes in parallel) and returns what to run back on the
     * worker thread with its result. Without a worker thread both run inline.
     */
    void runOffWorker(const std::string& lane, std::function<std::function<void()>()> io);

    /**
     * Inside a handler on the worker thread: no reply is sent when it returns;
     * the returned callback sends it later (call it on the worker, once).
     */
    std::function<void(Json)> deferReply();

    /** Lanes with work queued or running. */
    bool laneBusy(const std::string& lane) const;

    /** Waits up to timeoutMs for every lane to finish; false when one is still busy. */
    bool waitLanesIdle(std::int64_t timeoutMs);

private:
    struct Lane {
        BoundedQueue<std::function<void()>> jobs{256};
        std::thread thread;
        std::atomic<int> pending{0};
    };
    void stopLanes();
    std::string currentRequestId_;
    bool replyDeferred_ = false;
    Json pingReply() const;

    void writerLoop();
    void workerLoop();
    void handleLine(const std::string& line);
    void dispatch(const Request& request);
    Json invoke(const Handler& handler, const Request& request);
    void enqueueOutbound(std::string frame);
    void respondError(const std::string& requestId, const std::string& code,
                      const std::string& message, bool retryable, const Json& details = Json());

    std::unordered_map<std::string, Handler> handlers_;

    BoundedQueue<Request> inbound_;
    BoundedQueue<std::string> outbound_;

    std::thread writerThread_;
    std::thread workerThread_;

    std::atomic<bool> stopping_{false};
    std::atomic<bool> started_{false};
    std::atomic<std::size_t> handled_{0};
    std::function<void()> shutdownHook_;
    std::function<void(const std::string&)> sink_;
    RequestScope scope_;
    std::function<void(Request&)> requestFilter_;
    std::function<void(const Request&, Json&)> responseFilter_;
    std::string currentTerminalId_;
    std::string currentTerminalName_;

    // What the worker is doing right now, answered by core.ping from the reader thread.
    mutable std::mutex busyMutex_;
    std::string busyMethod_;
    std::int64_t busySinceMs_ = 0;

    mutable std::mutex lanesMutex_;
    std::map<std::string, std::unique_ptr<Lane>> lanes_;
    std::atomic<int> lanesPending_{0};
};

}  // namespace pos::ipc
