/** Words used on exports (shopping list, shop sheet). The app UI itself is English. */
export type Lang = "en" | "he";

const WORDS = {
  en: {
    shoppingList: "Shopping list", shopSheet: "Shop sheet", total: "Total", subtotal: "Subtotal", lumber: "Lumber",
    sheets: "Sheets", hardware: "Hardware", parts: "Parts", buy: "Buy", board: "Board", sheet: "Sheet", cutOrder: "Cut order",
    rip: "Rip", crosscut: "Crosscut", at: "at", offcut: "Offcut", waste: "waste", kerf: "Saw width", label: "Label",
    part: "Part", qty: "Qty", length: "Length", width: "Width", material: "Material", assembly: "Assembly",
    pickedUp: "picked up", grain: "Grain", fromWorkshop: "From your inventory", alreadyBought: "Already bought", each: "each",
    printed: "Printed", supplier: "Supplier", keep: "keep", cuts: "Cuts", piece: "piece",
    ends: "Ends", square: "square", bevel: "bevel", onSide: "on its side", shortPoint: "short",
    longPoint: "Long point", shortPointLabel: "Short point", section: "Section",
    angleNote: "Angles are off square: set the miter saw to them.",
  },
  he: {
    shoppingList: "רשימת קניות", shopSheet: "דף עבודה", total: "סה״כ", subtotal: "ביניים", lumber: "עץ", sheets: "לוחות",
    hardware: "פרזול", parts: "חלקים", buy: "לקנות", board: "קרש", sheet: "לוח", cutOrder: "סדר חיתוך", rip: "חיתוך לאורך",
    crosscut: "חיתוך לרוחב", at: "ב־", offcut: "שארית", waste: "פחת", kerf: "עובי מסור", label: "תווית", part: "חלק",
    qty: "כמות", length: "אורך", width: "רוחב", material: "חומר", assembly: "מכלול", pickedUp: "נאספו", grain: "כיוון סיבים",
    fromWorkshop: "מהמחסן שלך", alreadyBought: "כבר נקנה", each: "יחידה", printed: "הודפס", supplier: "ספק", keep: "לשמור",
    cuts: "חיתוכים", piece: "חתיכה",
    ends: "קצוות", square: "ישר", bevel: "שיפוע", onSide: "על הצד", shortPoint: "קצר",
    longPoint: "נקודה ארוכה", shortPointLabel: "נקודה קצרה", section: "חתך",
    angleNote: "הזוויות נמדדות מחיתוך ישר: זו הזווית לכוון במסור.",
  },
} as const;

export type WordKey = keyof (typeof WORDS)["en"];

export function t(lang: Lang, key: WordKey): string {
  return WORDS[lang][key];
}

/** Saw settings for a bar's two ends, or "" when both are square. */
export function endsText(lang: Lang, cuts: readonly { miter: number; bevel: number }[], faceUp?: string): string {
  if (!cuts.some((e) => e.miter || e.bevel)) return "";
  const one = (e: { miter: number; bevel: number }) =>
    !e.miter && !e.bevel ? t(lang, "square") : `${e.miter}°${e.bevel ? ` + ${t(lang, "bevel")} ${e.bevel}°` : ""}`;
  return cuts.map(one).join(" / ") + (faceUp === "side" ? ` (${t(lang, "onSide")})` : "");
}

export function dirOf(lang: Lang): "rtl" | "ltr" {
  return lang === "he" ? "rtl" : "ltr";
}
