---
name: apple-metal
version: 1.2.0
description: Apple GPU and CPU on Mac and iPhone (Metal 4 on macOS/iOS 26–27
  + Metal 3). MTLTensor, MTL4MachineLearningCommandEncoder, MSL shaders, tile
  memory, unified memory, Accelerate (vDSP/vImage/BNNS), and AppKit/UIKit
  MTKView bridges. Use when drawing, running compute kernels, fusing ML with
  graphics, or accelerating vector/image math.
---

# Apple GPU and CPU (Metal 4 / Metal 3 / Accelerate)

The same Metal runs on the Mac and on the iPhone. One `.metal` file is in both targets. The Swift that shows it is the split: **`NSViewRepresentable` (AppKit)** on the Mac, **`UIViewRepresentable` (UIKit)** on the iPhone/iPad. Both wrap `MTKView`.

Apple silicon and the iPhone have one memory. A buffer the CPU and the GPU both touch is `MTLResourceStorageModeShared`. Managed storage is for a discrete GPU on an old Mac. Do not stage a copy through it on Apple silicon or on the iPhone.

## Where the work runs

| Work | Place |
|---|---|
| Vector, image, or a small linear-algebra call | Accelerate (`vDSP`, `vImage`, BNNS) on the CPU |
| A draw, or a compute grid large enough to hide the launch | Metal compute / render |
| ML inference fused with compute/render on the GPU timeline (macOS/iOS 26+) | **Metal 4** (`MTLTensor` + `MTL4MachineLearningCommandEncoder` + `MTLPackage`) |
| A tensor graph on the GPU | Metal Performance Shaders Graph (`MPSGraph`) |
| A standalone model the Neural Engine should run | Core ML (`apple-ai`), not a custom shader |

A few thousand elements stay on the CPU. Launching a command buffer costs more than the math.

## Metal 4 — Native ML + Graphics (macOS/iOS 26–27)

On macOS 26+ / iOS 26+, Metal 4 adds first-class ML resources directly on the GPU timeline:

- **`MTLTensor`**: multi-dimensional ML tensor resource usable across compute, graphics, Shader ML, and ML encoders (FP16 / INT8 / INT4 in 26; FP8 / FP4 / INT2 added in macOS/iOS 27). Create via `device.makeTensor(descriptor:)` with `MTLTensorUsage.machineLearning`.
- **`MTL4MachineLearningCommandEncoder`**: compile a Core ML `.mlpackage` offline into an `MTLPackage`, open as `MTLLibrary`, build `MTL4MachineLearningPipelineState`, then dispatch from an `MTL4CommandBuffer`:
  - `makeMachineLearningCommandEncoder()` → `setPipelineState(_:)` → `setArgumentTable(_:)` → `dispatchNetwork(intermediatesHeap:)`
  - Synchronizes with compute/render passes on the same command buffer with zero CPU round-trip.

Guard Metal 4 APIs with `#available(macOS 26, iOS 26, *)` when supporting older deployment targets.

## Metal

`MTLCreateSystemDefaultDevice()` is the device. The command queue lives for the process. A command buffer is one frame or one dispatch.

The shader is MSL in a `.metal` file, compiled into the default library. A compute grid covers the elements. The threadgroup size is a multiple of the SIMD width, 32 on Apple GPUs, and it stays under `maxTotalThreadsPerThreadgroup`.

Apple GPUs, on the Mac and on the iPhone, are tile-based deferred. Attachments a pass fully overwrites use `MTLLoadActionClear` or `dontCare`, not `load`. On the iPhone, an attachment that no later pass samples is `MTLStorageModeMemoryless`. Memoryless lives in the tile. It is not a texture a later pass can read. A GPU-only buffer is `.private`.

`nextDrawable()` may be nil when the phone is under memory pressure. Skip the frame. Do not spin.

The iPhone drawable size is the view size times `contentScaleFactor`. A full-screen offscreen texture at 3x needs a measured reason.

When the scene is in the background, stop submitting. iOS suspends the GPU.

Hazard tracking stays on unless the pass order is already explicit. Keep three frames in flight. Wait on that semaphore. Do not call `waitUntilCompleted` on the main thread.

A GPU frame capture on the device is the measurement. The simulator does not prove the tile pass. A guess about occupancy is not.

## CPU

Accelerate replaces a hand-rolled loop when the call is vDSP-shaped or vImage-shaped. Swift concurrency is for I/O. The main thread does not wait on the GPU.

The operating system places work on performance and efficiency cores. Pin a thread only after a measurement showed a reason.

## See also

- `apple-ai` — a model, including one that should land on the Neural Engine
- `macos-app` — the app that ships this code
