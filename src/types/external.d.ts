declare module 'word-extractor' {
  export default class WordExtractor {
    extract(input: string | Buffer): Promise<{
      getBody(options?: { includeHeadersAndFooters?: boolean }): string;
      getHeaders(): string;
      getFooters(): string;
    }>;
  }
}
