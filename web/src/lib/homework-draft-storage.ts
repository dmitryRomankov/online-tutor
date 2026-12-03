export const homeworkDraftPrefix = 'online-tutor:homework:';

export function clearHomeworkDrafts() {
  try {
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(homeworkDraftPrefix)) sessionStorage.removeItem(key);
    }
  } catch {
    // Storage can be disabled in the browser.
  }
}
