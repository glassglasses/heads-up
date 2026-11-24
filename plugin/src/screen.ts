/** One glasses screen: a dim status bar, the framed card body and a dim hint bar. */
export interface Screen {
  status: string;
  body: string;
  hint: string;
}

/** Flattens a screen for logs and tests, top to bottom. */
export function screenText(screen: Screen): string {
  return [screen.status, screen.body, screen.hint].filter((part) => part !== '').join('\n');
}
