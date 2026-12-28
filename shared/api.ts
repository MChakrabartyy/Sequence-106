import type { Format, Report } from './engine.ts';

export interface RecordingSummary {
  id: string;
  name: string;
  format: Format;
  market: string;
  messages: number;
  gap_count: number;
  missing: number;
  trusted_share: number;
  ends: Report['ends'];
  bytes: number;
  created_ms: number;
  expires_ms: number;
  shared: boolean;
}

export interface SavedRecording extends RecordingSummary {
  share_token: string | null;
  report: Report;
}

export interface SharedReport {
  name: string;
  created_ms: number;
  expires_ms: number;
  report: Report;
}

export interface ApiKey {
  id: string;
  name: string;
  ending: string;
  created_ms: number;
}
