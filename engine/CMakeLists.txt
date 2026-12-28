cmake_minimum_required(VERSION 3.22)
project(sequence106 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

add_library(engine src/book.cpp src/capture.cpp src/answers.cpp vendor/yyjson/yyjson.c)
target_include_directories(engine PUBLIC include PRIVATE vendor/yyjson)
target_compile_options(engine PRIVATE $<$<COMPILE_LANGUAGE:CXX>:-Wall -Wextra -Werror>)

if(EMSCRIPTEN)
  add_executable(engine_wasm src/wasm.cpp)
  target_link_libraries(engine_wasm engine)
  target_compile_options(engine PRIVATE -O3 -fno-exceptions)
  target_compile_options(engine_wasm PRIVATE -O3 -fno-exceptions)
  # A plain .wasm file with no generated JavaScript, so one small loader works
  # in a browser, in Node and at the edge.
  # The memory comes from whoever loads it, so each can set a limit of its own.
  target_link_options(engine_wasm PRIVATE -O3 -fno-exceptions --no-entry -sSTANDALONE_WASM
                      -sALLOW_MEMORY_GROWTH -sIMPORTED_MEMORY -sINITIAL_MEMORY=4MB -sSTACK_SIZE=256KB)
  set_target_properties(engine_wasm PROPERTIES OUTPUT_NAME engine SUFFIX .wasm)
else()
  option(SANITIZE "Build the tests with address and undefined behaviour checks" ON)
  if(SANITIZE)
    target_compile_options(engine PUBLIC -fsanitize=address,undefined -fno-omit-frame-pointer)
    target_link_options(engine PUBLIC -fsanitize=address,undefined)
  endif()
  enable_testing()
  add_executable(engine_test tests/engine_test.cpp)
  target_link_libraries(engine_test engine)
  add_test(NAME engine COMMAND engine_test)
endif()
