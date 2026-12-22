// Written by scripts/build.mjs from web/shell/home.
import page from './home.generated.json'

/** The front page is complete HTML. The scenes show their last state until its scripts start. */
export const homeMarkup = (origin: string) => page.html.replaceAll('{origin}', origin)
export const homeStyle = page.css
export const homeFonts = page.fonts
