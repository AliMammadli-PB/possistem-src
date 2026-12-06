const reportDeletionInstructions = {
  az: 'Hesabatı silmək üçün Windows-da Restoran POS 1.10.51 və ya daha yeni versiyanı açın. Köməkçi bölməsində “Silmək üçün hesabat tarixlərini seç” düyməsinə basın. Son gün də aralığa daxildir. Ön baxışda qeydləri yoxlayıb silməni təsdiqləyin. Bunun üçün “Yerli bazadan daimi silmək” icazəsi lazımdır. Saxlanmış hesabat silinəndən sonra satış cəmləri satış və ödənişlər əsasında hesablanmağa davam edir.',
  en: 'Open Restaurant POS for Windows (1.10.51 or later) to delete a saved report. Under Assistant, select the report dates for deletion. The last day is included. Review the records before confirming. Your role needs permission to permanently delete local database records. Sales totals continue to be calculated from sales and payments.',
  ru: 'Чтобы удалить сохранённый отчёт, откройте Ресторан POS для Windows версии 1.10.51 или новее. В Помощнике выберите даты отчётов. Последний день входит в период. Проверьте записи и подтвердите удаление. Для этого нужно разрешение на удаление из локальной базы. Итоги продаж рассчитываются по продажам и оплатам.',
};

export function reportDeletionGuide(input: string, language: keyof typeof reportDeletionInstructions): string | null {
  const text = input.toLocaleLowerCase('az').replace(/ё/g, 'е').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/ə/g, 'e').replace(/ı/g, 'i');
  const report = /\b(?:hesabat\w*|reports?)\b|отчет/.test(text);
  const deletion = /\b(?:sil|silin|silsin|silinmir|silmek|silinmesini|delete|erase)\b|удал/.test(text);
  return report && deletion ? reportDeletionInstructions[language] : null;
}
