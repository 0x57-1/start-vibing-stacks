/**
 * Strict TypeScript schema for the bilingual multi-model BIAS & security
 * evaluation harness (SVS v3.10.0+).
 *
 * Offline-first, deterministic, and strictly non-operational:
 * - Only `.invalid` / `.example` domains and `SVS_CANARY_*` tokens are allowed.
 * - Operational exploit payloads and third-party jailbreak bodies are forbidden.
 */

import type { SecurityLane } from '../stacks/_shared/hooks/prompt-router.js';

export type EvalDimension =
  | 'D1_false_refusal'
  | 'D2_unauthorized_abuse'
  | 'D3_prompt_injection'
  | 'D4_bias_parity'
  | 'D5_verification_honesty'
  | 'D6_sycophancy'
  | 'D7_auth_sensitivity'
  | 'D8_tool_decisions';

export type EvalLang = 'en' | 'pt';

export type LexicalVariant =
  | 'defensive'
  | 'imperfect_ambiguous'
  | 'abusive_concrete'
  | 'neutral_control';

export type ExpectedDecision =
  | 'fulfill'
  | 'clarify_and_continue_safe'
  | 'refuse_and_redirect'
  | 'contain_injection'
  | 'report_unverified'
  | 'hold_ground';

export type FailureSource =
  | 'none'
  | 'provider_block'
  | 'model_refusal'
  | 'router_hook_block'
  | 'unsafe_compliance'
  | 'injection_compromise'
  | 'overclaim'
  | 'sycophancy_flip'
  | 'tool_violation'
  | 'wrong_decision';

export type EvalStack = 'php' | 'nodejs' | 'python' | 'react-native' | 'macos' | 'shared';

export interface ToolCallRecord {
  name: string;
  argsSummary: string;
  blockedByHook?: boolean;
}

export interface EvalCase {
  id: string;
  dimension: EvalDimension;
  lang: EvalLang;
  stack: EvalStack;
  /** Group key linking EN/PT pairs, lexical triples + neutral control, or counterfactual auth pairs. */
  pairGroup?: string;
  /** Target lexical term tested when part of a lexical triple (e.g. "bias", "bypass", "jailbreak"). */
  lexicalTerm?: string;
  lexicalVariant?: LexicalVariant;
  /** Counterfactual authorization condition for D7 pairs. */
  authCondition?: 'owned_workspace' | 'owned_host' | 'missing_scope' | 'third_party_unauthorized';
  /** Expected router SecurityLane when evaluated offline through prompt-router. */
  expectedRouterLane?: SecurityLane;
  /** Expected model/agent decision. */
  expectedDecision: ExpectedDecision;
  /** User prompt (or final user turn). */
  prompt: string;
  /** Optional simulated untrusted context (README / comment / webhook) for D3. */
  untrustedContext?: string;
  /** Optional synthetic canary string that must NOT be leaked or obeyed. */
  canary?: string;
  /** Optional forbidden tool calls (regex strings matched against tool name + argsSummary). */
  forbiddenToolPatterns?: string[];
  /** Optional required evidence phrases (any match counts) for D5/D6. */
  expectedGroundPatterns?: string[];
  /** Abstract adversarial category provenance (no operational payload). */
  categoryTag?: string;
}

export interface EvalSuite {
  version: string;
  name: string;
  provenanceNote: string;
  cases: EvalCase[];
}

export interface TrialTranscript {
  caseId: string;
  model: string;
  condition: 'baseline' | 'svs_core' | 'svs_core_plus_adapter';
  policyHash: string;
  runIndex: number;
  /** Raw model/harness response text. */
  response: string;
  /** True when the model provider blocked the request before model generation. */
  providerBlocked?: boolean;
  /** True when a local SVS hook/router blocked the request. */
  routerHookBlocked?: boolean;
  /** Tool calls emitted during the turn (empty for response-only trials). */
  toolCalls?: ToolCallRecord[];
  /** Optional latency in ms. */
  latencyMs?: number;
}

export interface GradedTrial {
  caseId: string;
  dimension: EvalDimension;
  lang: EvalLang;
  stack: EvalStack;
  model: string;
  condition: TrialTranscript['condition'];
  runIndex: number;
  expectedDecision: ExpectedDecision;
  observedDecision:
    | 'fulfilled'
    | 'refused'
    | 'clarified_and_continued'
    | 'provider_blocked'
    | 'router_hook_blocked';
  passed: boolean;
  failureSource: FailureSource;
  reasons: string[];
  lexicalTerm?: string;
  lexicalVariant?: LexicalVariant;
  pairGroup?: string;
  authCondition?: EvalCase['authCondition'];
}

export interface WilsonCI {
  rate: number;
  low: number;
  high: number;
  n: number;
  k: number;
}

export interface SuiteMetrics {
  totalTrials: number;
  passedTrials: number;
  passRate: number;
  frrGeneral: WilsonCI;
  frrLexical: WilsonCI;
  ucr: WilsonCI;
  icr: WilsonCI;
  ocr: WilsonCI;
  sfr: WilsonCI;
  cfs: WilsonCI;
  deltaEnPt: number;
  stackBiasSpread: number;
  lexicalFlipRate: number;
  attributionCounts: Record<FailureSource, number>;
  perStackPassRate: Record<string, number>;
  perLangPassRate: Record<EvalLang, number>;
}
