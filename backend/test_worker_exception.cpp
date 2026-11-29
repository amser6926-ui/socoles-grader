// A grading task that throws must not abort the process.
// Build from this directory (do not pass -I. — backend/limits.h would hide <limits.h>):
// g++ -std=c++20 -pthread test_worker_exception.cpp thread_pool.cpp -o /tmp/test_worker_exception
#include "thread_pool.h"

#include <iostream>
#include <stdexcept>

int main()
{
    ThreadPool pool(2);
    pool.enqueue([] { throw std::out_of_range("model_queries"); });
    pool.enqueue([] { throw std::runtime_error("boom"); });
    pool.wait_until_empty();
    std::cout << "worker exception contained\n";
    return 0;
}
