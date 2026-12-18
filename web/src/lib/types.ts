export type SupportedLanguage = "python" | "javascript";

export type DuelMode = "replay" | "live";

export type BenchPointStatus = "OK" | "TLE" | "ERROR" | "SKIPPED";

export interface BenchPoint {
  n: number;
  time_ms: number | null;
  status: BenchPointStatus;
  inputHash?: string;
  outputHash?: string;
  error?: string;
}

export interface ComplexityFit {
  alpha: number | null;
  r2: number | null;
  estimatedClass: string;
  validPoints: number;
  tleTriggered: boolean;
  maxOkN: number | null;
  maxOkMs: number | null;
}

export interface EquivalenceReport {
  passed: boolean;
  totalCases: number;
  passedCases: number;
  firstCounterexample?: {
    layer: "edge" | "random" | "red_scaled";
    inputSummary: string;
    expectedSummary: string;
    actualSummary: string;
    error?: string;
  };
}

export interface RedTeamAttack {
  round: number;
  vulnerabilityType: string;
  hypothesis: string;
  predictedComplexity: string;
  generatorCode: string;
  scaleGrid: number[];
  attackSummary: string;
  modelUsed: string;
}

export interface BlueTeamPatch {
  round: number;
  optimizedCode: string;
  dataStructureUsed: string;
  algorithmChange: string;
  expectedComplexity: string;
  rationale: string;
  modelUsed: string;
}

export interface DuelRound {
  round: number;
  redAttack: RedTeamAttack;
  beforePoints: BenchPoint[];
  beforeFit: ComplexityFit;
  bluePatch: BlueTeamPatch;
  equivalence: EquivalenceReport;
  afterPoints: BenchPoint[];
  afterFit: ComplexityFit;
  speedup: number | null;
  status: "blue_won" | "equivalence_failed" | "no_improvement" | "error";
  measured?: boolean;
  retriedFromEquivalence?: boolean;
}

export interface PresetProblem {
  id: string;
  title: string;
  category: string;
  language: SupportedLanguage;
  fnName: string;
  description: string;
  slowCode: string;
  randomGenCode: string;
  edgeCasesJson: string; // JSON array of argument arrays, e.g. [[[]], [[1]], [[5,5,5]]]
  defaultScaleGrid: number[];
  replayRounds: DuelRound[];
}

export interface ApiKeyOverrides {
  deepseekApiKey?: string;
  geminiApiKey?: string;
  redModel?: string;
  blueModel?: string;
}

export interface RedTeamRequest {
  language: SupportedLanguage;
  fnName: string;
  code: string;
  round: number;
  previousRoundSummary?: string;
  scaleGrid: number[];
  model?: string;
}

export interface BlueTeamRequest {
  language: SupportedLanguage;
  fnName: string;
  originalCode: string;
  currentCode: string;
  round: number;
  redAttack: RedTeamAttack;
  beforePoints: BenchPoint[];
  beforeFit: ComplexityFit;
  failedEquivalence?: EquivalenceReport["firstCounterexample"];
  model?: string;
}

// Mirrors contracts/benchmark-schema.json (v1.0.0)
export interface BenchmarkMethodAggregate {
  equivalence_pass_rate: number;
  red_hack_success_rate?: number | null;
  median_speedup: number | null;
  mean_alpha_before: number | null;
  mean_alpha_after: number | null;
  tle_resolution_rate: number | null;
}

export interface BenchmarkProblemMethodResult {
  equivalence_passed: boolean;
  rounds_used?: number;
  alpha: number | null;
  r2?: number | null;
  max_n_ms: number | null;
  speedup: number | null;
  data_structure_used: string;
  red_attack_summary?: string;
  points?: BenchPoint[];
}

export interface BenchmarkSummary {
  schema_version: string;
  generated_at: string;
  is_dry_run: boolean;
  models: {
    red_team: string;
    blue_team: string;
  };
  aggregate: {
    total_problems: number;
    methods: {
      baseline_static: BenchmarkMethodAggregate;
      baseline_random_fuzz: BenchmarkMethodAggregate;
      worstcase_duel: BenchmarkMethodAggregate;
    };
  };
  problems: Array<{
    id: string;
    title: string;
    category: string;
    original: {
      alpha: number | null;
      r2: number | null;
      max_n_ms: number | null;
      tle_triggered: boolean;
      points: BenchPoint[];
    };
    methods: {
      baseline_static: BenchmarkProblemMethodResult;
      baseline_random_fuzz: BenchmarkProblemMethodResult;
      worstcase_duel: BenchmarkProblemMethodResult;
    };
  }>;
}
