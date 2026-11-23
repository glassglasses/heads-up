export type AliasRisk = 'safe' | 'risky';
export type AssetKind = 'crypto' | 'stock';

export interface Alias {
  text: string;
  risk: AliasRisk;
}

export interface LexiconAsset {
  symbol: string;
  pair: string;
  name: string;
  kind: AssetKind;
  aliases: Alias[];
}
