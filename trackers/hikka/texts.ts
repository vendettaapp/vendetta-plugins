import type { Context } from "../../sdk/vendetta";
import { isEnglish } from "../../shared/words";

/** Everything that the plugin writes itself, in Ukrainian and English. The words are those of hikka.io where it has them. */
const TEXTS = {
  // Types, statuses and groups of genres, by their names in the API
  manga: ["Манґа", "Manga"], manhwa: ["Манхва", "Manhwa"], manhua: ["Маньхва", "Manhua"], one_shot: ["Ваншот", "One-shot"], doujin: ["Доджінші", "Doujinshi"],
  ongoing: ["Онґоїнґ", "Ongoing"], finished: ["Завершено", "Completed"], paused: ["Призупинено", "Hiatus"], discontinued: ["Припинено", "Cancelled"], announced: ["Анонс", "Upcoming"],
  unknown: ["Невідомо", "Unknown"],
  genre: ["Основне", "Genres"], theme: ["Тематичне", "Themes"], demographic: ["Демографічне", "Demographics"], explicit: ["Для дорослих", "Mature"],
  // Pages and sections
  history: ["Історія читання", "Reading History"],
  newcomers: ["Популярні новинки", "Popular New Series"], popular: ["Найпопулярніше", "Most Popular"], readers: ["Популярне на Hikka", "Popular on Hikka"],
  rated: ["Найвищі оцінки", "Highest Rated"], favourites: ["Улюблене на Hikka", "Most Loved on Hikka"], ukrainian: ["Перекладено українською", "Translated to Ukrainian"],
  popularManga: ["Популярна манґа", "Popular Manga"], popularManhwa: ["Популярна манхва", "Popular Manhwa"], popularManhua: ["Популярна маньхва", "Popular Manhua"], oneshots: ["Популярні ваншоти", "Popular One-shots"],
  added: ["Нове на Hikka", "New on Hikka"],
  collections: ["Колекції", "Collections"], articles: ["Новини та статті", "News & Articles"], reviews: ["Відгуки читачів", "Reader Reviews"], genres: ["Жанри", "Genres"],
  all: ["Усе", "All"], allTypes: ["Усі типи", "All types"], byPopularity: ["Популярні", "Popular"], byDate: ["Нові", "Newest"],
  // Articles and reviews
  news: ["Новини", "News"], articleReviews: ["Огляди", "Reviews"], original: ["Авторське", "Articles"], system: ["Системне", "Hikka"],
  yes: ["Рекомендує", "Recommended"], maybe: ["Має змішані враження", "Mixed Feelings"], no: ["Не рекомендує", "Not Recommended"],
  someone: ["Хтось", "Someone"],
  // Series pages
  share: ["Поділитися", "Share"], adult: ["18+", "adult"], about: ["Загальне", "Overview"], information: ["Інформація", "Information"], themes: ["Теми", "Themes"], links: ["Посилання", "Links"],
  related: ["Пов’язане", "Related"], reviewsTab: ["Відгуки", "Reviews"], moreBy: ["Інші роботи", "More by"],
  authors: ["Автори", "Authors"], artists: ["Художники", "Artists"], characters: ["Персонажі", "Characters"], mainRole: ["Головний", "Main"], author: ["Автор", "Author"], artist: ["Художник", "Artist"], magazine: ["Журнал", "Magazine"],
  published: ["Публікація", "Published"], final: ["Останній розділ", "Final chapter"], volume: ["Том", "Vol."], chapter: ["Розділ", "Ch."],
  translation: ["Українською", "In Ukrainian"], translated: ["Перекладено", "Translated"],
  onHikka: ["на Hikka", "on Hikka"], fromMal: ["Оцінки з MyAnimeList", "From MyAnimeList"],
  lists: ["У списках", "In Lists"], scores: ["Оцінки", "Scores"], franchise: ["Франшиза", "Franchise"],
  reading: ["Читаю", "Reading"], completed: ["Прочитано", "Completed"], planned: ["Заплановано", "Planned"], on_hold: ["Відкладено", "On hold"], dropped: ["Закинуто", "Dropped"],
  // Relations, from either side
  sequel: ["Сиквел", "Sequel"], prequel: ["Приквел", "Prequel"], side_story: ["Побічна історія", "Side story"], parent: ["Основна історія", "Parent story"],
  spin_off: ["Спіноф", "Spin-off"], origin: ["Оригінал", "Original story"], summary: ["Рекап", "Summary"], full: ["Повна історія", "Full story"],
  adaptation: ["Адаптація", "Adaptation"], source: ["Першоджерело", "Source"], alternative_version: ["Альтернативна версія", "Alternative version"],
  alternative_setting: ["Альтернативний сетинг", "Alternative setting"], universe: ["Спільна франшиза", "Same franchise"],
  // Names and links, by what shared calls them
  "Japanese": ["Японська", "Japanese"], "Korean": ["Корейська", "Korean"], "Chinese": ["Китайська", "Chinese"], "English": ["Англійська", "English"], "Ukrainian": ["Українська", "Ukrainian"],
  "Japanese, read out": ["Японська, латинкою", "Japanese, read out"], "Korean, read out": ["Корейська, латинкою", "Korean, read out"], "Chinese, read out": ["Китайська, латинкою", "Chinese, read out"],
  "Other Names": ["Синоніми", "Other Names"],
  "Other Languages": ["Читання українською", "Read in Ukrainian"], "Trackers": ["Трекери", "Trackers"], "Resources": ["Ресурси", "Resources"],
  // Search
  sort: ["Сортування", "Sort by"], bestMatch: ["За збігом", "Best match"], mostPopular: ["Найпопулярніші", "Most popular"], highestRated: ["Оцінка MAL", "Highest rated"],
  popularHikka: ["Найпопулярніші на Hikka", "Most popular on Hikka"], ratedHikka: ["Оцінка Hikka", "Highest rated on Hikka"], lovedHikka: ["Найулюбленіші на Hikka", "Most loved on Hikka"],
  latest: ["Нещодавно додані", "Latest"], updated: ["Нещодавно оновлені", "Recently updated"], newest: ["Спершу новіші", "Newest"], oldest: ["Спершу старіші", "Oldest"],
  hidden: ["Хентай та еротика з’являються лише в пошуку за назвою або коли вибрано ці жанри.", "Hentai and erotica only show up once you search for a name or pick them as a genre."],
  type: ["Тип", "Type"], status: ["Статус", "Status"], score: ["Оцінка MAL", "Score"], native: ["Оцінка Hikka", "Score on Hikka"], year: ["Рік виходу", "Year"], magazines: ["Журнали", "Magazine"],
} satisfies Record<string, [ukrainian: string, english: string]>;

/** What can be counted: one, two to four, more. English only has the first and the last. */
const COUNTED = {
  series: [["тайтл", "тайтли", "тайтлів"], ["series", "series"]],
  ratings: [["оцінка", "оцінки", "оцінок"], ["Rating", "Ratings"]],
  readers: [["читач", "читачі", "читачів"], ["Reader", "Readers"]],
  favourites: [["вподобання", "вподобання", "вподобань"], ["Favourite", "Favourites"]],
  chapters: [["розділ", "розділи", "розділів"], ["Chapter", "Chapters"]],
} satisfies Record<string, [ukrainian: [string, string, string], english: [string, string]]>;

export type Text = keyof typeof TEXTS;
export const t = (key: Text, ctx: Context): string => TEXTS[key][isEnglish(ctx) ? 1 : 0];
/** For words that come from the API or from shared. */
export const translated = (word: string, ctx: Context): string => (Object.hasOwn(TEXTS, word) ? t(word as Text, ctx) : word);

/** The noun that goes with a number. */
export function counted(n: number, what: keyof typeof COUNTED, ctx: Context): string {
  const [[one, few, many], [single, plural]] = COUNTED[what];
  if (isEnglish(ctx)) return n === 1 ? single : plural;
  // Shortened ones, such as 12k, are thousands.
  if (n >= 1000) return many;
  const last = n % 10;
  if (n % 100 >= 11 && n % 100 <= 14) return many;
  return last === 1 ? one : last >= 2 && last <= 4 ? few : many;
}
