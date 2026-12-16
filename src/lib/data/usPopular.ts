import type { SymbolInfo } from '../../types';
import { info } from './symbols';

/** Well-known US stocks and ETFs, searchable before an Alpaca key is set (prices still need the key). */
const LIST: [string, string][] = [
  ['AAPL', 'Apple'], ['MSFT', 'Microsoft'], ['NVDA', 'NVIDIA'], ['GOOGL', 'Alphabet (Google) A'], ['GOOG', 'Alphabet (Google) C'],
  ['AMZN', 'Amazon'], ['META', 'Meta Platforms'], ['TSLA', 'Tesla'], ['AVGO', 'Broadcom'], ['BRK.B', 'Berkshire Hathaway B'],
  ['TSM', 'Taiwan Semiconductor'], ['LLY', 'Eli Lilly'], ['JPM', 'JPMorgan Chase'], ['V', 'Visa'], ['MA', 'Mastercard'],
  ['UNH', 'UnitedHealth'], ['XOM', 'Exxon Mobil'], ['WMT', 'Walmart'], ['COST', 'Costco'], ['HD', 'Home Depot'],
  ['PG', 'Procter & Gamble'], ['JNJ', 'Johnson & Johnson'], ['ORCL', 'Oracle'], ['NFLX', 'Netflix'], ['AMD', 'Advanced Micro Devices'],
  ['CRM', 'Salesforce'], ['ADBE', 'Adobe'], ['INTC', 'Intel'], ['QCOM', 'Qualcomm'], ['TXN', 'Texas Instruments'],
  ['MU', 'Micron Technology'], ['AMAT', 'Applied Materials'], ['ASML', 'ASML Holding'], ['ARM', 'Arm Holdings'], ['SMCI', 'Super Micro Computer'],
  ['PLTR', 'Palantir'], ['SNOW', 'Snowflake'], ['CRWD', 'CrowdStrike'], ['PANW', 'Palo Alto Networks'], ['NET', 'Cloudflare'],
  ['SHOP', 'Shopify'], ['UBER', 'Uber'], ['ABNB', 'Airbnb'], ['PYPL', 'PayPal'], ['SQ', 'Block'],
  ['COIN', 'Coinbase'], ['HOOD', 'Robinhood'], ['MSTR', 'MicroStrategy'], ['RIVN', 'Rivian'], ['LCID', 'Lucid'],
  ['NIO', 'NIO'], ['BABA', 'Alibaba'], ['PDD', 'PDD Holdings'], ['JD', 'JD.com'], ['SONY', 'Sony'],
  ['DIS', 'Walt Disney'], ['KO', 'Coca-Cola'], ['PEP', 'PepsiCo'], ['MCD', "McDonald's"], ['SBUX', 'Starbucks'],
  ['NKE', 'Nike'], ['BA', 'Boeing'], ['CAT', 'Caterpillar'], ['GE', 'GE Aerospace'], ['F', 'Ford'],
  ['GM', 'General Motors'], ['T', 'AT&T'], ['VZ', 'Verizon'], ['PFE', 'Pfizer'], ['MRK', 'Merck'],
  ['ABBV', 'AbbVie'], ['NVO', 'Novo Nordisk'], ['BAC', 'Bank of America'], ['WFC', 'Wells Fargo'], ['GS', 'Goldman Sachs'],
  ['MS', 'Morgan Stanley'], ['C', 'Citigroup'], ['AXP', 'American Express'], ['BLK', 'BlackRock'], ['SCHW', 'Charles Schwab'],
  ['CVX', 'Chevron'], ['OXY', 'Occidental Petroleum'], ['IBM', 'IBM'], ['CSCO', 'Cisco'], ['DELL', 'Dell'],
  ['SPOT', 'Spotify'], ['RBLX', 'Roblox'], ['DKNG', 'DraftKings'], ['SOFI', 'SoFi'], ['AFRM', 'Affirm'],
  ['IONQ', 'IonQ'], ['RKLB', 'Rocket Lab'], ['ASTS', 'AST SpaceMobile'], ['VRT', 'Vertiv'], ['ANET', 'Arista Networks'],
  // ETFs
  ['SPY', 'SPDR S&P 500 ETF'], ['VOO', 'Vanguard S&P 500 ETF'], ['IVV', 'iShares Core S&P 500 ETF'], ['QQQ', 'Invesco QQQ (Nasdaq-100)'],
  ['QQQM', 'Invesco Nasdaq-100 ETF'], ['VTI', 'Vanguard Total Stock Market ETF'], ['VT', 'Vanguard Total World Stock ETF'],
  ['SCHD', 'Schwab US Dividend Equity ETF'], ['VYM', 'Vanguard High Dividend Yield ETF'], ['VUG', 'Vanguard Growth ETF'],
  ['VGT', 'Vanguard Information Technology ETF'], ['XLK', 'Technology Select Sector SPDR'], ['SMH', 'VanEck Semiconductor ETF'],
  ['SOXX', 'iShares Semiconductor ETF'], ['SOXL', 'Direxion Semiconductor Bull 3X'], ['TQQQ', 'ProShares UltraPro QQQ 3X'],
  ['ARKK', 'ARK Innovation ETF'], ['DIA', 'SPDR Dow Jones ETF'], ['IWM', 'iShares Russell 2000 ETF'], ['VNQ', 'Vanguard Real Estate ETF'],
  ['GLD', 'SPDR Gold Shares'], ['IAU', 'iShares Gold Trust'], ['SLV', 'iShares Silver Trust'], ['TLT', 'iShares 20+ Year Treasury Bond ETF'],
  ['BND', 'Vanguard Total Bond Market ETF'], ['SGOV', 'iShares 0-3 Month Treasury Bond ETF'], ['IBIT', 'iShares Bitcoin Trust ETF'],
  ['JEPI', 'JPMorgan Equity Premium Income ETF'], ['JEPQ', 'JPMorgan Nasdaq Equity Premium Income ETF'], ['VXUS', 'Vanguard Total International Stock ETF'],
];

export const US_POPULAR: SymbolInfo[] = LIST.map(([t, n]) => info(`US:${t}`, n));
