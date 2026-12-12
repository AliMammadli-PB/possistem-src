type Input = { inputCostMinor: number; extraCostMinor: number; quantity: number; waste: number; saleMinor: number };
type Result = { sellable: number; costMinor: number; revenueMinor: number; profitMinor: number; unitCostMinor: number | null; margin: number | null };
export function calculateBakery(input: Input): Result | null;
