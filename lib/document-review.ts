import { walkTokens } from 'marked';
import { splitLeadingTitle } from './document-markdown';
import { parseMarkdown, stripFrontMatter } from './markdown-outline';

const imageFile = /\.(?:png|jpe?g|webp|gif|avif)(?:[?#]|$)/i;

// A first line that only identifies the text: a date, or a field such as «Autor:».
const opensWithRecord =
   /^[\s>*_]*(?:(?:fecha|date|autora?|author|modelo|model|actualizado|updated)[*_]*\s*:|\d{4}-\d{2}-\d{2}|\d{1,2} de \p{L}+ de \d{4}|\d{1,2}\/\d{1,2}\/\d{4})/iu;

// What the saved text still needs, for the agent that wrote it. Empty when nothing stands out.
export function reviewDocumentBody(body: string) {
   const notes: string[] = [];

   const linked = new Set<string>();
   const embedded = new Set<string>();
   void walkTokens(parseMarkdown(body), (token) => {
      if (token.type === 'image') embedded.add(token.href);
      if (token.type === 'link' && imageFile.test(token.href)) linked.add(token.href);
   });
   const hidden = [...linked].filter((href) => !embedded.has(href)).length;
   if (hidden > 0) {
      notes.push(
         `${hidden} linked image(s) are not visible in the document. Embed them next to the text they support: ![what it shows](url).`
      );
   }

   const text = stripFrontMatter(body);
   const { title, body: content } = splitLeadingTitle(text);
   if (text !== body || title !== null || opensWithRecord.test(content)) {
      notes.push(
         'The body opens with a title, date or author. Triangle already shows them: start with the content.'
      );
   }
   return notes;
}

// Words that name the kind of text or join others, not its subject.
const commonWords = new Set(
   'analisis analysis comparacion comparison estudio study informe report investigacion research primer primera segundo segunda nuevo nueva new first the and for with del las los una uno con para por que sobre'.split(
      ' '
   )
);

function subjectWords(title: string, projectName: string) {
   const words = (text: string) =>
      text
         .normalize('NFD')
         .replace(/\p{Diacritic}/gu, '')
         .toLowerCase()
         .match(/[a-z0-9]{3,}/g) ?? [];
   const project = new Set(words(projectName));
   return new Set(
      words(title.replace(/\([^)]*\)/g, '')).filter(
         (word) => !commonWords.has(word) && !project.has(word)
      )
   );
}

// Documents of the project whose subject contains the new one, or the other way around.
export function findSameSubject<T extends { title: string }>(
   title: string,
   projectName: string,
   documents: T[]
) {
   const subject = subjectWords(title, projectName);
   return documents.filter((document) => {
      const other = subjectWords(document.title, projectName);
      const shared = [...subject].filter((word) => other.has(word)).length;
      return shared > 0 && shared === Math.min(subject.size, other.size);
   });
}
