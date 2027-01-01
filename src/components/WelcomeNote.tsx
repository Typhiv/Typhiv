// Word from the author of Typhiv (asked by the user on 1 Jan 2027): in English for everybody, at the first installation and in "What's new".
import { openExternal } from "../actions";

/** Public address given by the author for this (1 Jan 2027); empty: only GitHub is offered. */
export const CONTACT_MAIL = "amaury.wailliez@bluewin.ch";
export const CONTACT_PAGE = "https://github.com/Typhiv/Typhiv/issues";

export function WelcomeNote() {
  const link = (text: string, url: string) => <button className="text-acc underline" onClick={() => void openExternal(url)}>{text}</button>;
  return (
    <div lang="en" data-no-i18n data-testid="welcome-note" className="space-y-2 rounded-lg border border-line bg-raise/40 p-3 text-[13px]">
      <p>Hello, and thank you for trusting my app!</p>
      <p>I have tried to make Typhiv complete and easy to use. If something is not clear, click the <b>?</b> button at the bottom left: everything is explained there.</p>
      <p>You can also contact me {CONTACT_MAIL && <>by {link("email", `mailto:${CONTACT_MAIL}`)} or </>}on {link("GitHub", CONTACT_PAGE)}.</p>
      <p>Thank you!</p>
    </div>
  );
}
