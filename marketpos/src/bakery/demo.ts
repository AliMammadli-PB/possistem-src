import { initialRegisters, initialWarehouses } from '../data.demo';
import type { PersistedState, Product } from '../types';
import { bakeryCatalog } from './catalog';

export function createDemoState(): PersistedState {
  const products = bakeryCatalog.map(([id, name, category, priceMinor, costMinor, source], index): Product => ({
    id: 'bread-' + id,
    sku: 'CK-' + String(index + 1).padStart(3, '0'),
    barcode: '2000084' + String(index + 1).padStart(6, '0'),
    name: { az: name, ru: name, en: name },
    category,
    unit: 'əd',
    priceMinor, costMinor,
    taxRate: 0,
    supplier: 'Demo təchizatçı',
    minStock: 12,
    warehouseStock: { 'wh-main': 35 + index * 2, 'wh-sales': 14 + (index * 3) % 35 },
    accent: '#ad7344',
    image: { kind: 'url', url: './assets/retail-categories/bakery.webp' },
    comment: source === 'araz' ? 'Pərakəndə qiymət: Araz Supermarket' : 'Pərakəndə qiymət: Bazarstore',
    active: true,
    createdAt: Date.now(),
  }));
  return {
    schemaVersion: 5, products, sales: [], purchaseOrders: [], heldCarts: [], audits: [],
    warehouses: initialWarehouses.filter(warehouse => warehouse.id !== 'wh-cold').map(warehouse => ({
      ...warehouse, manager: 'Demo anbar işçisi',
    })),
    registers: initialRegisters,
    settings: {
      storeName: 'Demo Çörək Mağazası', legalName: '', taxId: '', phone: '', address: '',
      terminalName: 'Demo kassa', defaultWarehouseId: 'wh-sales', defaultRegisterId: 'reg-2',
      deviceRegisterId: 'reg-2', syncUrl: '', showProductImages: true,
      saleProductIds: JSON.stringify(products.map(product => product.id)),
    },
    syncQueue: 0,
  };
}
