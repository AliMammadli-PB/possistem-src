import { isCorek } from './edition';
import { Calculator, Package, Warehouse, ArrowLeftRight, ShoppingCart, ClipboardList, Tags, Handshake, Receipt, Landmark, Banknote, Coins, FileText, BarChart3, Download, Shield, PackageCheck, type LucideIcon } from 'lucide-react';
import { opsText } from './opsApi';
import type { Lang } from './types';

export function marketOperations(lang: Lang) {
 const t = (az: string, ru: string, en: string) => opsText(lang, az, ru, en);
 const tabs = [
  {id:'goods',name:t('Mallar','Товары','Goods'),frame:true,rights:['OPS_GOODS']},
  {id:'receiving',name:t('Mal qəbulu','Приёмка','Receiving'),rights:['OPS_PURCHASES']},
  {id:'stock',name:t('Anbar','Склад','Stock'),frame:true,rights:['OPS_STOCK']},
  {id:'transfers',name:t('Yerdəyişmə','Перемещения','Transfers'),rights:['OPS_TRANSFERS']},
  {id:'purchases',name:t('Alışlar','Закупки','Purchases'),frame:true,rights:['OPS_PURCHASES']},
  {id:'stocktake',name:t('Sayım','Инвентаризация','Stocktake'),frame:true,rights:['OPS_STOCKTAKE']},
  {id:'categories',name:t('Kateqoriyalar','Категории','Categories'),frame:true,rights:['OPS_CATEGORIES']},
  {id:'vendors',name:t('Partnyorlar','Партнёры','Partners'),frame:true,rights:['OPS_PARTNERS']},
  {id:'sales',name:t('Satışlar','Продажи','Sales'),frame:true,rights:['OPS_SALES']},
  {id:'kassa',name:t('Kassalar','Кассы','Registers'),frame:true,rights:['OPS_CASH']},
  {id:'expenses',name:t('Xərclər','Расходы','Expenses'),frame:true,rights:['OPS_EXPENSES']},
  {id:'salary',name:t('Maaşlar','Зарплаты','Salaries'),frame:true,rights:['OPS_SALARY']},
  {id:'documents',name:t('Ödəniş qaimələri','Платёжные документы','Payment documents'),rights:['OPS_DOCUMENTS']},
  ...(isCorek?[{id:'costing',name:t('Kalkulyasiya','Калькуляция','Costing'),frame:false,rights:['OPS_GOODS','OPS_PROFIT']}]:[]),
  {id:'income',name:t('Qazanc','Доход','Profit'),frame:true,rights:['OPS_PROFIT']},
  {id:'export',name:t('İxrac','Экспорт','Export'),frame:true,rights:['OPS_EXPORT']},
  {id:'users',name:t('İstifadəçilər','Пользователи','Users'),rights:['OPS_USERS']},
 ] satisfies {id:string;name:string;frame?:boolean;rights:string[]}[];
 const icons:Record<string, LucideIcon>={costing:Calculator,goods:Package,receiving:PackageCheck,stock:Warehouse,transfers:ArrowLeftRight,purchases:ShoppingCart,stocktake:ClipboardList,categories:Tags,vendors:Handshake,sales:Receipt,kassa:Landmark,expenses:Banknote,salary:Coins,documents:FileText,income:BarChart3,export:Download,users:Shield};
 const hints:Record<string,[string,string,string]> = {
  goods:['Ad, barkod və məhsul kartları','Названия, штрихкоды и карточки','Names, barcodes and product cards'],
  receiving:['Təchizatçı və qəbul qaiməsi','Поставщик и документ приёмки','Supplier and receipt document'],
  stock:['Anbar və filial üzrə qalıq','Остатки по складам и филиалам','Balances by warehouse and branch'],
  transfers:['Anbarlar arasında mal hərəkəti','Движение товаров между складами','Move goods between warehouses'],
  purchases:['Alış sifarişləri, qaimələr və borc','Заказы, накладные и задолженность','Orders, invoices and amounts due'],
  sales:['Çeklər, satışlar və qaytarmalar','Чеки, продажи и возвраты','Receipts, sales and returns'],
  stocktake:['Faktiki say və fərqlər','Фактический остаток и расхождения','Physical count and differences'],
  categories:['Məhsul qruplarını qurun','Настроить группы товаров','Organize product groups'],
  vendors:['Təchizatçı və müştərilər','Поставщики и клиенты','Suppliers and customers'],
  kassa:['Növbələr və kassa hərəkətləri','Смены и операции кассы','Shifts and cash movements'],
  expenses:['Mağazanın xərcləri','Расходы магазина','Store expenses'],
  salary:['İşçilərin hesablaşmaları','Расчёты с сотрудниками','Employee payments'],
  documents:['Ödənişlərin sənədləri','Платёжные документы','Payment records'],
  costing:['Çörək üzrə alış, istehsal və maya dəyəri','Закупка, выпечка и себестоимость','Bread purchase, production and unit cost'],
  income:['Maya dəyəri və mənfəət','Себестоимость и прибыль','Cost of goods and profit'],
  export:['Cədvəlləri fayla çıxarın','Выгрузка таблиц','Export spreadsheets'],
  users:['İşçilər, rollar və giriş','Сотрудники, роли и доступ','Staff, roles and access'],
 };
 const area=(id:string)=>['goods','receiving','stock','transfers','stocktake','categories','costing'].includes(id)
  ? t('Mallar və anbar','Товары и склад','Inventory')
  : ['purchases','sales','vendors'].includes(id)
  ? t('Ticarət','Торговля','Trade')
  : ['kassa','expenses','income','export','documents'].includes(id)
  ? t('Maliyyə','Финансы','Finance') : t('Heyət','Персонал','Staff');
 return tabs.map(tab => ({
   ...tab, frame: 'frame' in tab && tab.frame, label: tab.name, image: 'market-ops-' + tab.id, icon: icons[tab.id] ?? Package,
   group: area(tab.id), hint: hints[tab.id] ? t(...hints[tab.id]!) : '',
 }));
}
