#include <metal_stdlib>
using namespace metal;

[[ stitchable ]] half4 finish(float2 position, half4 color, float cool) {
    float t = 0.5 + 0.5 * cos(position.x * 0.018 + sin(position.y * 0.12));
    float3 warm = mix(float3(1.0, 0.26, 0.07), float3(1.0, 0.82, 0.2), t);
    float3 blue = mix(float3(0.05, 0.28, 0.95), float3(0.16, 0.97, 0.9), t);
    return half4(half3(mix(warm, blue, cool)), color.a);
}
