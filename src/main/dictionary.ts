import markdown from '../../resources/dictionary.md?raw';

/** Terms that go into the AI's instructions. They ship with the app, so every new version reaches everyone. */
export const dictionary = markdown.replaceAll('\r\n', '\n');
