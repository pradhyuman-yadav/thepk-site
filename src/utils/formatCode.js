/** Code formatting with Prettier. It is large, so it only loads when someone formats something. */

const babel = () => import('prettier/plugins/babel');
const estree = () => import('prettier/plugins/estree');
const postcss = () => import('prettier/plugins/postcss');
const html = () => import('prettier/plugins/html');

export const LANGUAGES = {
  javascript: {
    label: 'JavaScript and JSX',
    parser: 'babel',
    plugins: [babel, estree],
    example: 'function calculateTotal(items){let total=0;for(let i=0;i<items.length;i++){total+=items[i].price;}return total;}',
  },
  typescript: {
    label: 'TypeScript',
    parser: 'babel-ts',
    plugins: [babel, estree],
    example: 'interface Item{price:number}\nconst total=(items:Item[]):number=>items.reduce((sum,item)=>sum+item.price,0)',
  },
  html: {
    label: 'HTML',
    parser: 'html',
    plugins: [html, postcss, babel, estree],
    example: '<div><h1>Title</h1><p>Content</p><style>p{margin:0}</style></div>',
  },
  css: {
    label: 'CSS',
    parser: 'css',
    plugins: [postcss],
    example: '.container{width:100%;height:auto;background-color:#fff;margin:0;padding:20px;}',
  },
  json: {
    label: 'JSON',
    parser: 'json',
    plugins: [babel, estree],
    example: '{"name":"Ada","languages":["en","fr"],"active":true}',
  },
};

/** Throws an Error with a message for the visitor. */
export const formatCode = async (code, language) => {
  const { parser, plugins } = LANGUAGES[language];
  let prettier;
  let loaded;
  try {
    [prettier, ...loaded] = await Promise.all([import('prettier/standalone'), ...plugins.map((load) => load())]);
  } catch {
    throw new Error('The formatter could not be loaded. Check your connection, then reload the page.');
  }
  try {
    return await prettier.format(code, { parser, plugins: loaded.map((plugin) => plugin.default ?? plugin) });
  } catch (error) {
    const { line, column } = error.loc?.start ?? {};
    const reason = error.message.split('\n')[0].replace(/\s*\(\d+:\d+\)$/, '');
    throw new Error(line ? `Line ${line}, column ${column}: ${reason}` : reason);
  }
};
