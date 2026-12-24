/**
 * The part of Bun's shell that scripts/ uses, so `bun run typecheck` can read these files without
 * @types/bun, which would replace the `fetch` type that the packages and their tests compile against.
 */
declare module "bun" {
  interface ShellResult extends Promise<{ exitCode: number }> {
    text(): Promise<string>;
    quiet(): ShellResult;
  }
  export function $(strings: TemplateStringsArray, ...values: (string | string[])[]): ShellResult;
}
