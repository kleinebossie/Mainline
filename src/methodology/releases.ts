import researchRelease from "@/methodology/releases/research-1.0.0.json";
import research110Release from "@/methodology/releases/research-1.1.0.json";
import research120Release from "@/methodology/releases/research-1.2.0.json";
import research130Release from "@/methodology/releases/research-1.3.0.json";
import research140Release from "@/methodology/releases/research-1.4.0.json";
import research150Release from "@/methodology/releases/research-1.5.0.json";

export type MethodologyReleaseChannel = "stub" | "research";

export interface MethodologyReleaseMetadata {
  readonly version: string;
  readonly channel: MethodologyReleaseChannel;
  readonly releasedOn: string;
  readonly sourceDocument: string;
  readonly summary: string;
  readonly retainedBestGuesses: readonly string[];
  readonly deliberateStubs: readonly string[];
  readonly evidenceChanges: readonly string[];
  readonly aggregateBasis: string;
  readonly limitations: readonly string[];
  readonly rollbackNotes: string;
  readonly rollbackVersion: string | null;
}

function freezeMetadata(
  metadata: MethodologyReleaseMetadata,
): MethodologyReleaseMetadata {
  return Object.freeze({
    ...metadata,
    retainedBestGuesses: Object.freeze([...metadata.retainedBestGuesses]),
    deliberateStubs: Object.freeze([...metadata.deliberateStubs]),
    evidenceChanges: Object.freeze([...metadata.evidenceChanges]),
    limitations: Object.freeze([...metadata.limitations]),
  });
}

const STUB_RELEASE = freezeMetadata({
  version: "stub-0.1.0",
  channel: "stub",
  releasedOn: "2026-06-21",
  sourceDocument: "planning/METHODOLOGY.md",
  summary:
    "Pre-release initial configuration retained for historic programs.",
  retainedBestGuesses: [],
  deliberateStubs: [
    "The complete methodology was not yet released as the active configuration.",
  ],
  evidenceChanges: ["None. This was a pre-release initial configuration."],
  aggregateBasis:
    "None. No Mainline observational aggregate informed this release.",
  limitations: ["Not an evidence-complete methodology release."],
  rollbackNotes: "Historic only. Do not activate without owner review.",
  rollbackVersion: null,
});

const RESEARCH_RELEASE = freezeMetadata(
  researchRelease as MethodologyReleaseMetadata,
);
const RESEARCH_110_RELEASE = freezeMetadata(
  research110Release as MethodologyReleaseMetadata,
);
const RESEARCH_120_RELEASE = freezeMetadata(
  research120Release as MethodologyReleaseMetadata,
);
const RESEARCH_130_RELEASE = freezeMetadata(
  research130Release as MethodologyReleaseMetadata,
);
const RESEARCH_140_RELEASE = freezeMetadata(
  research140Release as MethodologyReleaseMetadata,
);
const RESEARCH_150_RELEASE = freezeMetadata(
  research150Release as MethodologyReleaseMetadata,
);

export const METHODOLOGY_RELEASES: Readonly<
  Record<string, MethodologyReleaseMetadata>
> = Object.freeze({
  [STUB_RELEASE.version]: STUB_RELEASE,
  [RESEARCH_RELEASE.version]: RESEARCH_RELEASE,
  [RESEARCH_110_RELEASE.version]: RESEARCH_110_RELEASE,
  [RESEARCH_120_RELEASE.version]: RESEARCH_120_RELEASE,
  [RESEARCH_130_RELEASE.version]: RESEARCH_130_RELEASE,
  [RESEARCH_140_RELEASE.version]: RESEARCH_140_RELEASE,
  [RESEARCH_150_RELEASE.version]: RESEARCH_150_RELEASE,
});

export function methodologyReleaseFor(
  version: string,
): MethodologyReleaseMetadata {
  const release = METHODOLOGY_RELEASES[version];
  if (!release) {
    throw new Error(`Unknown methodology release "${version}"`);
  }
  return release;
}
