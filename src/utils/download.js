/** Save a data: or blob: address as a file. */
export const download = (href, name) => {
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
};
