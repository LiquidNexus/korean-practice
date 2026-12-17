# 한글 Practice

A small personal Korean study app that works offline. It's meant to be added to an iPhone home screen.

- **Hangul**: all 40 letters with notes and native-speaker recordings, a syllable builder, and quizzes
  (letter → sound, listen → letter, listen → word), plus reading practice with spaced repetition.
- **Vocabulary**: 823 words in 18 topics, as flashcards with spaced repetition, multiple-choice quizzes
  in both directions, and a searchable list. Words are spoken by the device's Korean voice.

It's a static site with no build step. To run it locally, use `python3 -m http.server` and open
http://localhost:8000. Progress is stored in the browser's `localStorage`, on the device only.

## Install on iPhone

Open the GitHub Pages URL in **Safari**, tap **Share → Add to Home Screen**, then open the app
from its icon. To use everything offline, go to **More → Download all recordings** once.

## Credits and license

Letter descriptions, letter images, audio recordings, practice words and vocabulary lists come from
the [Korean Wiki Project](https://www.koreanwikiproject.com/) and are licensed under
[CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/). This project is
non-commercial, is shared under the same license, and isn't affiliated with the Korean Wiki Project.
