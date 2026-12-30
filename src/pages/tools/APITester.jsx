import { useState } from 'react';
import { CopyButton, Examples, SavedList, ToggleGroup, ToolMessage, ToolNotes, ToolPage } from '../../components/ToolUi';
import { METHODS, hasBody, sendRequest } from '../../utils/apiRequest';
import { checkJson, formatJson } from '../../utils/jsonText';
import { useSavedItems } from '../../utils/useSavedItems';

const EMPTY_ROWS = [{ key: '', value: '' }];
const EMPTY_REQUEST = { url: '', method: 'GET', headers: EMPTY_ROWS, params: EMPTY_ROWS, body: '' };

const SAMPLES = {
  'Sample GET': { url: 'https://jsonplaceholder.typicode.com/posts/1' },
  'Sample POST': {
    url: 'https://jsonplaceholder.typicode.com/posts',
    method: 'POST',
    body: JSON.stringify({ title: 'foo', body: 'bar', userId: 1 }, null, 2),
  },
  'GitHub API': { url: 'https://api.github.com/users/github' },
};

const cleanRows = (rows) => {
  const usable = (Array.isArray(rows) ? rows : [])
    .filter((row) => typeof row?.key === 'string' && typeof row.value === 'string')
    .map(({ key, value }) => ({ key, value }));
  return usable.length ? usable : EMPTY_ROWS;
};

const cleanSaved = ({ id, url, method, headers, params, body, timestamp }) =>
  id && typeof url === 'string' && METHODS.includes(method)
    ? {
        id,
        url,
        method,
        headers: cleanRows(headers),
        params: cleanRows(params),
        body: typeof body === 'string' ? body : '',
        timestamp: String(timestamp ?? ''),
      }
    : null;

/** Name and value pairs. `noun` is "Header" or "Parameter". */
const RowEditor = ({ noun, rows, onChange }) => {
  const update = (index, change) => onChange(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  const remove = (event, index) => {
    // This button is about to go: keep the focus close by
    event.currentTarget.closest('.tool-group').querySelector('.add-row').focus();
    onChange(rows.filter((_, i) => i !== index));
  };
  return (
    <div className="tool-group">
      {rows.map((row, i) => (
        <div key={i} className="tool-row is-wrapping">
          <input
            type="text"
            className="tool-field"
            value={row.key}
            onChange={(e) => update(i, { key: e.target.value })}
            placeholder={`${noun} name`}
            aria-label={`${noun} ${i + 1} name`}
            autoCapitalize="none"
            spellCheck={false}
          />
          <input
            type="text"
            className="tool-field"
            value={row.value}
            onChange={(e) => update(i, { value: e.target.value })}
            placeholder="Value"
            aria-label={`${noun} ${i + 1} value`}
            autoCapitalize="none"
            spellCheck={false}
          />
          <button type="button" className="tool-btn" onClick={(e) => remove(e, i)}>
            Remove <span className="visually-hidden">{noun.toLowerCase()} {i + 1}</span>
          </button>
        </div>
      ))}
      <div className="tool-actions">
        <button type="button" className="tool-btn add-row" onClick={() => onChange([...rows, EMPTY_ROWS[0]])}>
          Add {noun}
        </button>
      </div>
    </div>
  );
};

const BodyEditor = ({ method, body, onChange }) => {
  const used = hasBody(method);
  const isJson = body.trim() !== '' && !checkJson(body);
  return (
    <div className="tool-group">
      <label htmlFor="request-body">Request body</label>
      <textarea
        id="request-body"
        className="tool-field"
        value={body}
        onChange={(e) => onChange(e.target.value)}
        placeholder="JSON, XML or plain text"
        disabled={!used}
        spellCheck={false}
        rows={8}
      />
      <p>
        {used
          ? 'JSON is sent as application/json unless you set a Content-Type header.'
          : 'Only POST, PUT and PATCH requests send a body.'}
      </p>
      <div className="tool-actions">
        <button type="button" className="tool-btn" onClick={() => onChange(formatJson(body))} disabled={!used || !isJson}>
          Format JSON
        </button>
      </div>
    </div>
  );
};

const Response = ({ response }) => {
  const [tab, setTab] = useState('body');
  return (
    <>
      <p>
        <code>{response.request}</code>
      </p>
      <ToggleGroup
        label="Response view"
        value={tab}
        onChange={setTab}
        options={[
          ['body', 'Body'],
          ['headers', `Headers (${response.headers.length})`],
        ]}
      />
      {tab === 'body' && !response.body && <p>The response has no body.</p>}
      {tab === 'body' && response.body && (
        <>
          <pre className="tool-output" data-no-wipe="" tabIndex={0} aria-label="Response body">
            {response.body}
          </pre>
          <div className="tool-actions">
            <CopyButton text={response.body} label="Copy Response" />
          </div>
        </>
      )}
      {tab === 'headers' && (
        <>
          <table className="tool-table">
            <thead>
              <tr>
                <th scope="col">Header</th>
                <th scope="col">Value</th>
              </tr>
            </thead>
            <tbody>
              {response.headers.map(([name, value]) => (
                <tr key={name}>
                  <td>{name}</td>
                  <td>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>Browsers only show pages the headers that the API allows them to see.</p>
        </>
      )}
    </>
  );
};

const APITester = () => {
  const [request, setRequest] = useState(EMPTY_REQUEST);
  const [tab, setTab] = useState('headers');
  const [result, setResult] = useState({}); // { response } or { error }
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState({}); // about saving
  const saved = useSavedItems('apiRequests', cleanSaved);

  const { url, method, headers, params, body } = request;
  const change = (part) => setRequest({ ...request, ...part });
  const countNamed = (rows) => rows.filter((row) => row.key.trim()).length;

  const send = async (event) => {
    event.preventDefault();
    setLoading(true);
    setResult({});
    setResult(
      await sendRequest(request).then(
        (response) => ({ response }),
        (error) => ({ error: error.message })
      )
    );
    setLoading(false);
  };

  const save = () =>
    setNotice(
      saved.add(request)
        ? { text: 'Request saved in this browser.' }
        : { error: 'The request was not saved: this browser has no storage left for this site, or blocks it.' }
    );

  const load = (next) => {
    setRequest({ ...EMPTY_REQUEST, ...next });
    setNotice({});
    setTab(next.body ? 'body' : 'headers');
  };

  const { response, error } = result;

  return (
    <ToolPage
      title="API Testing Tool"
      intro="Send a request to an API and read its response. Requests go straight from your browser to the address you enter."
    >
      <section className="tool-group">
        <h2>Request</h2>
        <form className="tool-row is-wrapping" onSubmit={send}>
          <select className="tool-field" value={method} onChange={(e) => change({ method: e.target.value })} aria-label="HTTP method">
            {METHODS.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <input
            type="text"
            inputMode="url"
            className="tool-field"
            value={url}
            onChange={(e) => change({ url: e.target.value })}
            placeholder="https://api.example.com/users"
            aria-label="Request URL"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit" className="tool-btn is-main" disabled={loading}>
            {loading ? 'Sending...' : 'Send'}
          </button>
        </form>
        <p>
          Use a full https:// address; http:// only works for localhost. The API has to allow calls from other websites (CORS).
        </p>
        <Examples label="Samples" examples={Object.entries(SAMPLES)} onPick={load} />
      </section>

      <section className="tool-group">
        <ToggleGroup
          label="Request parts"
          value={tab}
          onChange={setTab}
          options={[
            ['headers', `Headers (${countNamed(headers)})`],
            ['params', `Parameters (${countNamed(params)})`],
            ['body', 'Body'],
            ['saved', `Saved (${saved.items.length})`],
          ]}
        />
        {tab === 'headers' && <RowEditor noun="Header" rows={headers} onChange={(rows) => change({ headers: rows })} />}
        {tab === 'params' && <RowEditor noun="Parameter" rows={params} onChange={(rows) => change({ params: rows })} />}
        {tab === 'body' && <BodyEditor method={method} body={body} onChange={(text) => change({ body: text })} />}
        {tab === 'saved' && (
          <SavedList
            items={saved.items}
            empty="No saved requests yet."
            describe={(item) => `${item.method} ${item.url}`}
            onLoad={load}
            onDelete={saved.remove}
          />
        )}
      </section>

      <section className="tool-group">
        <div className="tool-actions">
          <button type="button" className="tool-btn" onClick={save} disabled={!url.trim()}>
            Save Request
          </button>
        </div>
        <p>
          Saved requests stay in this browser as plain text, including headers such as Authorization. Do not save keys or passwords on
          a shared computer.
        </p>
        <ToolMessage {...notice} />
      </section>

      <section className="tool-group">
        <h2>Response</h2>
        <ToolMessage
          text={response ? `Status ${response.status}, ${response.time} ms, ${response.size} bytes` : 'The response will appear here.'}
          error={error}
        />
        {response && <Response response={response} />}
      </section>

      <ToolNotes
        title="API Testing Features"
        items={[
          ['Methods', METHODS.join(', ')],
          ['Headers', 'Add your own, for example for authentication. Browsers do not let a page set some, such as Cookie, Host and Origin'],
          ['Parameters', 'Added to the address and encoded for you'],
          ['Response', 'Status, time, size, headers and body. JSON is indented, with its numbers unchanged'],
          ['Saved requests', 'Keep the requests you use often and load them again'],
        ]}
      />
    </ToolPage>
  );
};

export default APITester;
