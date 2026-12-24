// Both supported BPE pre-tokenizers end a piece at a line feed before a
// letter or digit. The feed can merge *backwards*, so count it with the
// preceding line. Retain a full-encoding fallback for all other starts
// (including "/" on o200k) and never estimate a token from a character.
type Count = (value: string) => Promise<number>;

export class RecallPacket {
  text = "";
  tokens = 0;
  private closedTokens = 0;

  constructor(private readonly limit: number, private readonly count: Count) {}

  async append(line: string): Promise<boolean> {
    if (!line || !this.limit) return false;
    const split = !this.text || /^[\p{L}\p{N}]/u.test(line);
    const prefix = split ? this.closedTokens : 0;
    if (prefix >= this.limit) return false;
    const part = split ? line : this.text + "\n" + line;
    const tokens = prefix + await this.count(part);
    if (tokens > this.limit) return false;
    this.closedTokens = prefix + await this.count(part + "\n");
    this.tokens = tokens;
    this.text = this.text ? this.text + "\n" + line : line;
    return true;
  }
}
