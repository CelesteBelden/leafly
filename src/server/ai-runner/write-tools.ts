/**
 * The tools only a chat run gets (docs/adr/0012). Each writes a suggestion or starts a run.
 * Its own module, free of server code, so the AI panel can import it too.
 */
export const WRITE_TOOLS = [
  "suggest_goal",
  "suggest_rule",
  "draft_proposal",
  "look_up_funds",
  "write_lesson",
  "draft_initial_ips",
  "suggest_policy_revision",
] as const;
