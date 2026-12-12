// Rebuild the smaller tiers after regenerating the three source maps.
// Requires libwebp (brew install webp). Run from the repository root:
// c++ -O3 -std=c++17 -I/opt/homebrew/include tools/compact.cpp -L/opt/homebrew/lib -lwebp -o /tmp/compact
// /tmp/compact
#include <webp/decode.h>
#include <webp/encode.h>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
using Bytes = std::vector<uint8_t>;

Bytes read(const std::string& path) {
    std::ifstream input(path, std::ios::binary | std::ios::ate);
    if (!input || input.tellg() <= 0) throw std::runtime_error("Cannot open " + path);
    Bytes bytes(input.tellg());
    input.seekg(0);
    if (!input.read(reinterpret_cast<char*>(bytes.data()), bytes.size()))
        throw std::runtime_error("Cannot read " + path);
    return bytes;
}

void write(const std::string& path, const uint8_t* data, size_t size) {
    std::ofstream output(path, std::ios::binary);
    output.write(reinterpret_cast<const char*>(data), size);
    output.close();
    if (!output) throw std::runtime_error("Cannot write " + path);
    std::printf("%s  %zu bytes\n", path.c_str(), size);
}

Bytes decode(const std::string& path, int width, int height) {
    const auto data = read(path);
    int w, h;
    if (!WebPGetInfo(data.data(), data.size(), &w, &h) || w != width || h != height)
        throw std::runtime_error("Unexpected WebP dimensions or header in " + path);
    Bytes pixels(width * height * 3);
    if (!WebPDecodeRGBInto(data.data(), data.size(), pixels.data(), pixels.size(), width * 3))
        throw std::runtime_error("Cannot decode " + path);
    return pixels;
}

void encode(const std::string& path, const Bytes& rgb, int w, int h, float quality) {
    uint8_t* data = nullptr;
    const size_t size = WebPEncodeRGB(rgb.data(), w, h, w * 3, quality, &data);
    std::unique_ptr<uint8_t, decltype(&WebPFree)> owner(data, WebPFree);
    if (!size) throw std::runtime_error("Cannot encode " + path);
    write(path, data, size);
}

// Approximate the shader's power-law sky decoding with RMS. Add back a
// fraction of the brightest star in its own color. Leave faint dust alone.
void starBlock(const uint8_t* start, int stride, int scale, uint8_t* out) {
    int squared[3] = {};
    int peak = 0;
    const uint8_t* star = start;
    for (int y = 0; y < scale; ++y) {
        for (int x = 0; x < scale; ++x) {
            const uint8_t* p = start + y * stride + 3 * x;
            for (int c = 0; c < 3; ++c) squared[c] += p[c] * p[c];
            int light = p[0] + 2 * p[1] + p[2];
            if (light > peak) {
                peak = light;
                star = p;
            }
        }
    }
    double weight = (scale == 4 ? 0.33 : 0.15) * std::clamp((peak - 96) / 256.0, 0.0, 1.0);
    for (int c = 0; c < 3; ++c) {
        double rms = std::sqrt(squared[c]) / scale;
        out[c] = std::lround(rms + weight * (star[c] - rms));
    }
}

void skyMaps() {
    constexpr int width = 8192, height = 4096;
    const auto sky = decode("public/galaxy.webp", width, height);
    for (int scale : {2, 4}) {
        int w = width / scale, h = height / scale;
        Bytes rgb(w * h * 3);
        for (int y = 0; y < h; ++y) {
            for (int x = 0; x < w; ++x) {
                const auto* block = sky.data() + 3 * scale * (y * width + x);
                starBlock(block, width * 3, scale, rgb.data() + 3 * (y * w + x));
            }
        }
        encode(scale == 4 ? "public/compact/sky.webp" : "public/sky.webp", rgb, w, h, 94);
    }
}

// Strands are scalar data, sampled from red. Average in stored units.
void strands() {
    constexpr int w = 2048, h = 1024, stride = 2 * w * 3;
    const auto plasma = decode("public/plasma.webp", w * 2, h * 2);
    Bytes rgb(w * h * 3);
    for (int y = 0; y < h; ++y) {
        for (int x = 0; x < w; ++x) {
            const auto* p = plasma.data() + 2 * y * stride + 6 * x;
            int mean = (p[0] + p[3] + p[stride] + p[stride + 3] + 2) / 4;
            std::fill_n(rgb.data() + 3 * (y * w + x), 3, mean);
        }
    }
    encode("public/compact/strands.webp", rgb, w, h, 91);
}

// Match the runtime 2x2x2 box mip and integer rounding for all RGBA channels.
void vapor() {
    constexpr int n = 128, row = 4 * n, slice = row * n;
    const auto source = read("public/vapor.bin");
    if (source.size() != n * slice) throw std::runtime_error("Invalid public/vapor.bin size");
    Bytes mip(source.size() / 8);
    size_t i = 0;
    for (int z = 0; z < n; z += 2) {
        for (int y = 0; y < n; y += 2) {
            for (int x = 0; x < n; x += 2) {
                const auto* p = source.data() + z * slice + y * row + x * 4;
                for (int c = 0; c < 4; ++c) {
                    int sum = 0;
                    for (int k : {0, row, slice, slice + row}) sum += p[k + c] + p[k + c + 4];
                    mip[i++] = (sum + 4) / 8;
                }
            }
        }
    }
    write("public/compact/vapor.bin", mip.data(), mip.size());
}
} // namespace

int main() {
    try {
        std::filesystem::create_directory("public/compact");
        skyMaps();
        strands();
        vapor();
    } catch (const std::exception& error) {
        std::fprintf(stderr, "compact: %s\n", error.what());
        return 1;
    }
}
