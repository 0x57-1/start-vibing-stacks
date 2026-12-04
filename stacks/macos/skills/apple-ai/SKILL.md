---
name: apple-ai
version: 1.1.0
description: On-device AI on Mac and iPhone (Dec 2026). Four-tier runtime
  choice: Apple Foundation Models (SystemLanguageModel), MLX Swift
  (mlx-swift-lm + MLXFoundationModels for quantized local open-weights LLMs &
  embeddings on unified memory), Core ML (.mlpackage on Neural Engine), and
  Metal 4 (MTLTensor / MTL4MachineLearningCommandEncoder). Covers on-device
  RAG with sqlite-vec, guided @Generable output, tool-calling security, and
  profiling with os_signpost.
---

# On-device AI (Mac & iPhone — Dec 2026)

Four runtimes. Pick by where the weights live and which compute unit should own them:

| Runtime | Use |
|---|---|
| **Apple Foundation Models** | System model already on Mac/iPhone (`SystemLanguageModel.default`). Text, `@Generable` structured output, Swift `Tool` calls. Zero weights in the repo. |
| **MLX Swift (`mlx-swift-lm`)** | Local quantized open-weights LLMs & embeddings (4-bit/8-bit Qwen/Llama/Gemma, `MLXEmbedders`) running on Apple Silicon unified memory. On macOS/iOS 27.0 SDK, `MLXFoundationModels` (`MLXLanguageModel`) conforms directly to `FoundationModels.LanguageModel` so `LanguageModelSession`, `@Generable`, and `Tool` calling work unchanged. |
| **Core ML (`.mlpackage`)** | Converted custom models (vision, audio, embeddings, classifiers) targeting the **Neural Engine** (ANE), GPU, or CPU. |
| **Metal 4 (`MTLTensor` / `MTL4MachineLearningCommandEncoder`) & MPSGraph** | Custom ML passes synchronized directly with GPU compute/render passes (`apple-metal`). |

Do not invent an id for the system model. Always check availability before the first call. A device with Apple Intelligence off or no Metal device takes a clean fallback path and never crashes.

## 1. Apple Foundation Models

`import FoundationModels`.

`SystemLanguageModel.default.availability` is the gate. `.available` is the only case that calls the model. Any other case shows the reason (device not eligible, Apple Intelligence off, or model not ready).

`LanguageModelSession` holds the transcript. Instructions belong to the session. A typed result is `@Generable`. Streaming is `streamResponse`. One session is not shared by two concurrent calls.

## 2. MLX Swift (`mlx-swift-lm` + `MLXFoundationModels`)

Use MLX Swift when you need custom open-weights models, local embeddings (`MLXEmbedders`), reasoning models, or offline capability independent of Apple Intelligence eligibility:

- Add `mlx-swift-lm` via Swift Package Manager (plus `swift-huggingface` and `swift-transformers` when using `#huggingFaceLanguageModel`; link `MLXLLM` into your target).
- On macOS/iOS 27.0 SDK (`@available(macOS 27.0, iOS 27.0, *)`), wrap an MLX model in `MLXLanguageModel` and pass it into `LanguageModelSession(model:)` — explicit `capabilities: [.guidedGeneration, .toolCalling, .reasoning, .vision]` gate what the model may do.
- Quantize weights (4-bit / 8-bit) and download/cache models into Application Support or Hub cache — **never** bundle gigabyte weight files into git or the main app binary.
- Respect memory pressure on iPhone (set GPU cache limit and unload/evict model containers on background / memory warning).

## 3. Core ML (Neural Engine)

Convert with `coremltools` outside the app (apply W4/W8 weight compression or palettization before shipping). The app loads the compiled `.mlmodelc` / `.mlpackage`.

Load `MLModel` once off the main actor, never on every view appear. Keep `MLComputeUnits.all` by default; pin `.cpuAndNeuralEngine` or `.cpuAndGPU` only after measuring.

The Neural Engine wants **fixed or enumerated input shapes** and a batch that fits. A shape that changes on every call falls off the Neural Engine onto GPU or CPU.

## 4. On-Device RAG & Security (`sqlite-vec` + `ai-llm-security`)

Pipeline: `MLXEmbedders` / Core ML embedding model → `sqlite-vec` (`vec0`) + SQLite FTS5 hybrid search inside GRDB → top-K chunks passed as **delimited untrusted data** into `LanguageModelSession`.

- Validate every Swift `Tool` argument in code; never execute shell/SQL/file deletes directly from unvalidated model output (`ai-llm-security` LLM05/ASI02).
- Never put API keys or user credentials into prompts; cloud fallback keys live in **Keychain**, never `UserDefaults`.
- Time `prediction` / token throughput with `os_signpost` and Instruments (`xctrace`), never one cold call. Never block `@MainActor`.

## See also

- `apple-metal` — Metal 4 (`MTLTensor`, `MTL4MachineLearningCommandEncoder`), Metal 3, and Accelerate
- `sqlite-vec` — hybrid vector + FTS5 search inside GRDB
- `ai-llm-security` — prompt injection, tool validation, OWASP Agentic Top 10 (2026)
- `macos-app` — signing the app that ships a local model
