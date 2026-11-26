import { viMessages, type Messages } from "./vi";

export type SupportedLocale = "vi";

const dictionaries: Record<SupportedLocale, Messages> = {
  vi: viMessages,
};

export function getMessages(locale: SupportedLocale = "vi"): Messages {
  return dictionaries[locale] ?? viMessages;
}

export { viMessages };
