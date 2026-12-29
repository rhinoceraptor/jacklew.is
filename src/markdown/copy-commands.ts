// Shiki transformer that adds a Copy button to shell-session code blocks in posts:
// blocks whose first line starts with a "$ " or "# " prompt. The commands to copy,
// without the prompts or any output lines in between, are worked out here at build
// time and stored on the button; the post page's script only does the copying.
import type { ShikiConfig } from 'astro';

type ShikiTransformer = NonNullable<ShikiConfig['transformers']>[number];

const PROMPT = /^[$#] /;
// Shell sessions are written as plain code blocks; leave real languages alone
// (a Python block can start with a "# comment").
const SHELL_LANGUAGES = new Set(['plaintext', 'text', 'sh', 'bash', 'shell', 'zsh', 'console', 'shellsession']);

/** "$ cd x\nsome output\n$ make \\\n  all" -> "cd x\nmake \\\n  all" */
export function commandsFrom(text: string): string {
  const commands: string[] = [];
  let continuing = false;
  for (const line of text.split('\n')) {
    if (PROMPT.test(line)) commands.push(line.replace(PROMPT, ''));
    else if (continuing) commands.push(line);
    else continue;
    continuing = line.trimEnd().endsWith('\\');
  }
  return commands.join('\n');
}

function isShellSession(code: string, lang: string): boolean {
  if (!SHELL_LANGUAGES.has(lang)) return false;
  const first = code.split('\n').find((line) => line.trim());
  return !!first && PROMPT.test(first);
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
