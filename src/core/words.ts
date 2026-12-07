// A built-in list of common English words for the word strip and the proof, so real
// words can be read from the first letters on (PLAN.md, "Working with it"). The words
// are filtered to the letters that exist, so with n and o the strip reads "no on noon"
// and with e added it gains "none neon one".
//
// Hand-written for this app: about 883 everyday words, lowercase a to z only.

const LIST = `
  a able about above across act add after again age ago air all almost alone along already also
  always am among an and animal another answer any anything appear are area arm around art as ask
  at away back bad bag ball bank base be bear beat beautiful became because become bed been before
  began begin behind being believe below best better between big bird black blood blue board boat
  body bone book born both bottom box boy bread break bring brother brought brown build built burn
  but buy by call came can car care carry case cat catch cause cell center certain chair chance
  change check child children choose church circle city class clean clear close cloud coat cold
  color come common company complete condition consider contain continue control cook cool copy
  corn corner could count country course cover cow create cross crowd cry cup current cut dance
  dark day dead deal dear decide deep describe design desk detail did die differ different dinner
  direct do doctor does dog dollar done door down draw dream dress drink drive drop dry during
  each ear early earth east easy eat edge effect egg eight either else end enemy enough enter
  equal even evening event ever every exact example except eye face fact fair fall family far farm
  fast father fear feed feel feet fell felt few field fight figure fill final find fine finger
  finish fire first fish five floor flower fly follow food foot for force forest form forward
  found four free fresh friend from front fruit full fun game garden gas gave general get girl
  give glass go god gold gone good got govern grand grass great green grew ground group grow guess
  guide had hair half hand happen happy hard has hat have he head hear heard heart heat heavy held
  help her here high hill him his history hit hold hole home hope horse hot hour house how huge
  human hundred hunt hurry idea if image imagine in inch include indeed industry inside instead
  interest into iron is island it its job join joy jump just keep kept key kind king kitchen knew
  know land language large last late laugh law lay lead learn least leave led left leg less let
  letter level lie life lift light like line lion list listen little live long look lost lot loud
  love low machine made main major make man many map mark market master match matter may me mean
  measure meat meet melody member men metal method middle might mile milk mind minute miss modern
  moment money month moon more morning most mother motion mountain mouth move much music must my
  name nation natural near need neon never new news next nice night nine no noise none noon nor
  north nose not note nothing notice noun now number object ocean of off offer office often oh oil
  old on once one only onion open or order other our out over own page paint pair paper paragraph
  parent park part party pass past path pay people perhaps person pick picture piece place plain
  plan plant play please point poor position possible pound power press pretty print probable
  problem process produce product proper protect proud prove pull push put question quick quiet
  quite race radio rain raise ran reach read ready real reason receive record red region remember
  repeat reply rest result return rich ride right ring rise river road rock roll roof room root
  rope rose round row rule run safe said sail salt same sand sat save saw say school science sea
  season seat second section see seed seem seen sell send sense sent separate serve set settle
  seven several shall shape share sharp she sheep shell shine ship shoe shop shore short should
  shoulder shout show side sight sign silent silver simple since sing single sister sit six size
  skin sky sleep slow small smell smile snow so soft soil soldier some son song soon sort sound
  south space speak special speed spell spend spoke spot spread spring square stand star start
  state station stay step stick still stone stood stop store story straight strange stream street
  strong student study subject such sudden sugar summer sun supply suppose sure surface surprise
  sweet swim system table tail take talk tall teach team tell ten term test than thank that the
  their them then there these they thick thin thing think third this those though thought thousand
  three through throw thus tie time tiny to today together told tone too took tool top total touch
  toward town track trade train travel tree tribe trip trouble true try tube turn twenty two type
  under unit until up upon us use usual valley value very view village visit voice vowel wait walk
  wall want war warm was wash watch water wave way we wear weather week weight well went were west
  what wheel when where whether which while white who whole whose why wide wife wild will win wind
  window wing winter wire wish with woman women wonder wood word work world would write wrong year
  yellow yes yet you young your zero nun nod doom mood mono demon income lemon melon menu omen
  opinion million minion union unite unique cocoa coconut cotton button cannon canon node dome
  hone honey humor mourn modem endure unmoved
`;

export const WORDS: readonly string[] = LIST.split(/\s+/).filter(Boolean);

/** Words made only of the given letters, in list order. */
export function wordsFor(letters: Iterable<string>): string[] {
  const have = new Set(letters);
  return WORDS.filter((w) => [...w].every((c) => have.has(c)));
}

/**
 * The control string for a letter: nnxnn ooxoo with x replaced (PLAN.md, "Working with
 * it"). A capital sits between capitals, HHxHH OOxOO, and a figure between figures,
 * 00x00 11x11 (phase 7).
 */
export function controlString(letter: string): string {
  if (/^[A-Z]$/.test(letter)) return `HH${letter}HH OO${letter}OO`;
  if (/^[0-9]$/.test(letter)) return `00${letter}00 11${letter}11`;
  return `nn${letter}nn oo${letter}oo`;
}
