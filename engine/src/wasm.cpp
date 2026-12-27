// The functions the JavaScript loader calls. Text goes in through a buffer from
// `take` and comes back as an address, with its length in `answer_size`.
#include "s106/capture.hpp"

#include <cstdlib>

#define EXPORT(name) extern "C" __attribute__((export_name(#name)))

namespace {

std::string answer;

const char* reply(std::string text) {
  answer = std::move(text);
  return answer.data();
}

}  // namespace

EXPORT(take) char* take(std::size_t size) { return static_cast<char*>(std::malloc(size)); }
EXPORT(give_back) void give_back(char* buffer) { std::free(buffer); }
EXPORT(answer_size) std::size_t answer_size() { return answer.size(); }

EXPORT(open) s106::Capture* open(const char* market, std::size_t size) {
  return new s106::Capture(std::string(market, size));
}
EXPORT(close) void close(s106::Capture* capture) { delete capture; }
EXPORT(feed) void feed(s106::Capture* capture, const char* bytes, std::size_t size) {
  capture->feed({bytes, size});
}
EXPORT(finish) void finish(s106::Capture* capture) { capture->finish(); }

EXPORT(report) const char* report(const s106::Capture* capture) {
  return reply(s106::report_json(*capture));
}
EXPORT(messages)
const char* messages(const s106::Capture* capture, std::size_t from, std::size_t count) {
  return reply(s106::messages_json(*capture, from, count));
}
EXPORT(book) const char* book(s106::Capture* capture, std::size_t index, std::size_t depth) {
  return reply(s106::book_json(*capture, index, depth));
}
EXPORT(history)
const char* history(const s106::Capture* capture, std::size_t columns, std::size_t rows) {
  return reply(s106::history_json(*capture, columns, rows));
}
EXPORT(find) const char* find(const s106::Capture* capture, double number) {
  return reply(s106::find_json(*capture, static_cast<std::uint64_t>(number)));
}
EXPORT(sound) const char* sound(const s106::Capture* capture) { return reply(capture->sound()); }
