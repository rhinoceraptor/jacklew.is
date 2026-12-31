// Shiki transformer that adds a Copy button to shell-session code blocks in posts:
// blocks whose first line starts with a "$ " or "# " prompt. The text to copy is just
// the commands, without the prompts or any output. It's extracted here at build time and
// stored on the button, and the post page's script copies it to the clipboard.
import type { ShikiConfig } from 'astro';

type ShikiTransformer = NonNullable<ShikiConfig['transformers']>[number];

const PROMPT = /^[$#] /;
// Only look for prompts in these languages. In others, a "# " at the start of a line can
// mean something else, such as a comment in Python.
const SHELL_LANGUAGES = new Set(['plaintext', 'text', 'sh', 'bash', 'shell', 'zsh', 'console', 'shellsession']);

/**
 * Extracts the commands from a shell session, including lines continued with a backslash:
 * "$ cd x\nsome output\n$ make \\\n  all" -> "cd x\nmake \\\n  all"
 */
export function commandsFrom(text: string): string {
  const commands: string[] = [];
  let continuing = false;
  for (const line of text.split('\n')) {
    const isPrompt = PROMPT.test(line);
    if (!isPrompt && !continuing) continue; // output
    commands.push(isPrompt ? line.replace(PROMPT, '') : line);
    continuing = line.trimEnd().endsWith('\\');
  }
  return commands.join('\n');
}

function isShellSession(code: string, lang: string): boolean {
  if (!SHELL_LANGUAGES.has(lang)) return false;
  const firstLine = code.split('\n').find((line) => line.trim() !== '');
  return firstLine !== undefined && PROMPT.test(firstLine);
}

export function copyCommands(): ShikiTransformer {
  return {
    name: 'copy-commands',
    // Wraps the <pre> so the button stays put while the code scrolls sideways.
    // Astro keeps only the first root node, so everything goes inside the wrapper.
    root(root) {
      if (!isShellSession(this.source, this.options.lang)) return;
      const pre = root.children.find((node) => node.type === 'element');
      if (!pre) return;
      root.children = [
        {
          type: 'element',
          tagName: 'div',
          properties: { className: ['code-block'] },
          children: [
            pre,
            {
              type: 'element',
              tagName: 'button',
              properties: {
                type: 'button',
                className: ['copy-code'],
                ariaLabel: 'Copy commands',
                dataCommands: commandsFrom(this.source),
              },
              children: [{ type: 'text', value: 'Copy' }],
            },
            {
              type: 'element',
              tagName: 'span',
              properties: { className: ['visually-hidden'], role: 'status' },
              children: [],
            },
          ],
        },
      ];
    },
  };
}
