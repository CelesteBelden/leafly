/**
 * The single entry point for all AI calls (docs/adr/0005). Locally it will start `claude -p`
 * with Leafly's tools; in the cloud the Claude Agent SDK takes its place. The full contract
 * (tools, streaming, the teaching skill) is designed in step 3, issue #19.
 */
export interface AiRunner {
  run(request: AiRequest): Promise<AiResult>;
}

export interface AiRequest {
  prompt: string;
}

export interface AiResult {
  text: string;
}

export function getAiRunner(): AiRunner {
  return {
    run: () => Promise.reject(new Error("AI runner is not implemented yet: see issue #19")),
  };
}
