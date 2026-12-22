const logos: [RegExp, string][] = [[/claude/i, 'claude'], [/codex|openai|chatgpt/i, 'codex'], [/cursor/i, 'cursor'], [/gemini/i, 'gemini'],
  [/opencode/i, 'opencode'], [/copilot/i, 'copilot'], [/antigravity/i, 'antigravity']]
/** The address of an agent's own logo. */
export function agentLogo(name: string) {
  const found = logos.find(([test]) => test.test(name))
  return found && '/home/agents/' + found[1] + '.svg'
}
