const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8000';
export interface GenerationRequest { prompt: string; duration_seconds?: number; instrumental?: boolean }
export async function requestGeneration(input: GenerationRequest) {
  const response = await fetch(`${API_BASE}/v1/generations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  if (!response.ok) throw new Error(`Generation API returned ${response.status}`);
  return response.json() as Promise<{ id: string; status: string; provider: string; message: string }>;
}
