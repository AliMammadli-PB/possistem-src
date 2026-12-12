export function calculateBakery({ inputCostMinor, extraCostMinor, quantity, waste, saleMinor }) {
  if (![inputCostMinor, extraCostMinor, quantity, waste, saleMinor].every(value => Number.isSafeInteger(value) && value >= 0) || waste > quantity) {
    return null;
  }
  const sellable = quantity - waste;
  const costMinor = inputCostMinor + extraCostMinor;
  const revenueMinor = sellable * saleMinor;
  if (!Number.isSafeInteger(costMinor) || !Number.isSafeInteger(revenueMinor)) return null;
  const profitMinor = revenueMinor - costMinor;
  return {
    sellable, costMinor, revenueMinor, profitMinor,
    unitCostMinor: sellable ? Math.ceil(costMinor / sellable) : null,
    margin: revenueMinor ? profitMinor / revenueMinor : null,
  };
}
