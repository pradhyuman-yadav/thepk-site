/**
 * Copy text to the clipboard.
 * @returns {Promise<Boolean>} Whether it worked: the browser may refuse, or have no clipboard at all
 */
export const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};
