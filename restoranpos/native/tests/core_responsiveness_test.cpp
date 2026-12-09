#include <atomic>
#include <chrono>
#include <condition_variable>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "catch_amalgamated.hpp"

#include "pos/Common.hpp"
#include "pos/ipc/StdioServer.hpp"
#include "pos/protocol_generated.hpp"

/**
 * Yanar Dönər, 2026-11-23 .. 12-04: 301 request timeouts (license.status, core.ping,
 * orders.get ...) and a card payment that took 95 742 ms, because a printer write
 * ran on the core's only worker thread. Device I/O now runs on printer lanes and a
 * ping is answered by the reader thread.
 */
namespace {

class Harness {
public:
    Harness() {
        server.setOutputSink([this](const std::string& frame) {
            std::lock_guard<std::mutex> lock(mutex);
            frames.push_back(pos::Json::parse(frame));
            changed.notify_all();
        });
    }
    ~Harness() { server.requestStop(); }

    void send(const std::string& id, const std::string& method) {
        server.receiveLine(pos::Json{{"requestId", id}, {"method", method},
                                     {"protocolVersion", pos::protocol::kProtocolVersion},
                                     {"payload", pos::Json::object()}}.dump());
    }

    /** The response to `id`, waiting up to `ms`; null when it did not come. */
    pos::Json response(const std::string& id, int ms) {
        std::unique_lock<std::mutex> lock(mutex);
        pos::Json found;
        changed.wait_for(lock, std::chrono::milliseconds(ms), [&] {
            for (const auto& f : frames) {
                if (f.value("requestId", "") == id) { found = f; return true; }
            }
            return false;
        });
        return found;
    }

    // Declared before the server: its writer thread uses them until the server is gone.
    std::mutex mutex;
    std::condition_variable changed;
    std::vector<pos::Json> frames;
    pos::ipc::StdioServer server;
};

}  // namespace

TEST_CASE("a slow printer write does not hold up the next request", "[ipc][lanes][prodlog]") {
    Harness h;
    std::atomic<bool> recorded{false};
    std::atomic<bool> recordedOnWorker{false};
    std::thread::id worker;
    h.server.registerHandler("sale.pay", [&](const pos::ipc::Request&) {
        worker = std::this_thread::get_id();
        h.server.runOffWorker("printer:usb", [&]() {
            std::this_thread::sleep_for(std::chrono::milliseconds(1500));  // the stalled USB write
            return std::function<void()>([&]() {
                recordedOnWorker = std::this_thread::get_id() == worker;
                recorded = true;
            });
        });
        return pos::Json{{"paid", true}};
    });
    h.server.registerHandler("tables.list", [](const pos::ipc::Request&) { return pos::Json{{"tables", 0}}; });
    h.server.start();
    REQUIRE(h.server.threaded());

    const auto started = pos::monotonicMs();
    h.send("pay", "sale.pay");
    h.send("tables", "tables.list");
    REQUIRE_FALSE(h.response("pay", 1000).is_null());
    REQUIRE_FALSE(h.response("tables", 1000).is_null());
    CHECK(pos::monotonicMs() - started < 1000);  // both answered while the printer is still busy
    CHECK(h.server.laneBusy("printer:usb"));

    REQUIRE(h.server.waitLanesIdle(5000));
    for (int i = 0; i < 100 && !recorded; ++i) std::this_thread::sleep_for(std::chrono::milliseconds(20));
    CHECK(recorded);
    CHECK(recordedOnWorker);  // the job row is written by the thread that owns the database
}

TEST_CASE("a ping is answered while a handler is busy, and says with what", "[ipc][ping][prodlog]") {
    Harness h;
    h.server.registerHandler("reports.z", [](const pos::ipc::Request&) {
        std::this_thread::sleep_for(std::chrono::milliseconds(1600));
        return pos::Json::object();
    });
    h.server.start();
    h.send("z", "reports.z");
    std::this_thread::sleep_for(std::chrono::milliseconds(1100));
    h.send("ping", "core.ping");
    const auto pong = h.response("ping", 300);
    REQUIRE_FALSE(pong.is_null());
    CHECK(pong.at("data").at("pong") == true);
    CHECK(pong.at("data").at("busy") == true);
    CHECK(pong.at("data").at("busyMethod") == "reports.z");
    CHECK(pong.at("data").at("busyMs").get<std::int64_t>() >= 1000);
    REQUIRE_FALSE(h.response("z", 2000).is_null());
}

TEST_CASE("without a worker thread lane work runs inline", "[ipc][lanes][prodlog]") {
    pos::ipc::StdioServer server;
    bool done = false;
    server.runOffWorker("printer:x", [&]() { return std::function<void()>([&] { done = true; }); });
    CHECK(done);
}

TEST_CASE("a deferred reply arrives when the printer lane is done", "[ipc][lanes][prodlog]") {
    // print.enqueue answers with the job's final status (the test page screen
    // reads it), but without holding the worker while the printer writes.
    Harness h;
    h.server.registerHandler("print.enqueue", [&](const pos::ipc::Request&) {
        auto reply = h.server.deferReply();
        h.server.runOffWorker("printer:com1", [reply]() {
            std::this_thread::sleep_for(std::chrono::milliseconds(600));
            return std::function<void()>([reply]() { reply(pos::Json{{"status", "completed"}}); });
        });
        return pos::Json{{"status", "processing"}};  // ignored: the reply is deferred
    });
    h.server.registerHandler("tables.list", [](const pos::ipc::Request&) { return pos::Json::object(); });
    h.server.start();
    h.send("print", "print.enqueue");
    h.send("tables", "tables.list");
    REQUIRE_FALSE(h.response("tables", 400).is_null());  // not behind the printer
    CHECK(h.response("print", 100).is_null());
    const auto printed = h.response("print", 3000);
    REQUIRE_FALSE(printed.is_null());
    CHECK(printed.at("data").at("status") == "completed");
    REQUIRE(h.server.waitLanesIdle(2000));
    int replies = 0;
    {
        std::lock_guard<std::mutex> lock(h.mutex);
        for (const auto& f : h.frames) replies += f.value("requestId", "") == "print";
    }
    CHECK(replies == 1);
}
