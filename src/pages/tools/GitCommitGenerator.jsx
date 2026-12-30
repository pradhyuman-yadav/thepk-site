import { useState } from 'react';
import { CopyButton, Examples, ToolMessage, ToolNotes, ToolPage } from '../../components/ToolUi';
import { COMMIT_TYPES, buildCommitMessage } from '../../utils/commitMessage';

const EXAMPLES = [
  'Add user authentication system',
  'Fix login validation bug',
  'Update API documentation',
  'Refactor database connection logic',
  'Add unit tests for payment module',
];

const GitCommitGenerator = () => {
  const [changes, setChanges] = useState('');
  const [picked, setPicked] = useState('');
  const { message, type } = buildCommitMessage(changes, picked);

  const clearAll = () => {
    setChanges('');
    setPicked('');
  };

  return (
    <ToolPage
      title="Git Commit Generator"
      intro="Describe what you changed and get a commit message in the conventional commit format. The type is guessed from your words, and you can pick another one."
    >
      <div className="tool-group">
        <label htmlFor="changes">Describe your changes</label>
        <textarea
          id="changes"
          className="tool-field"
          value={changes}
          onChange={(e) => setChanges(e.target.value)}
          placeholder="Add user authentication with JWT tokens"
          rows={4}
        />
        <Examples examples={EXAMPLES} onPick={setChanges} />
      </div>

      <div className="tool-group">
        <label htmlFor="commit-type">Type</label>
        <select id="commit-type" className="tool-field" value={picked} onChange={(e) => setPicked(e.target.value)}>
          <option value="">Guess from the text</option>
          {Object.keys(COMMIT_TYPES).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <ToolMessage text={type && `Type: ${type}. ${COMMIT_TYPES[type]}.`} />
      </div>

      <div className="tool-group">
        <label htmlFor="commit-message">Commit message</label>
        <textarea
          id="commit-message"
          className="tool-field"
          value={message}
          readOnly
          placeholder="Your commit message will appear here"
          rows={4}
        />
        <div className="tool-actions">
          <CopyButton text={message} what="commit message" disabled={!message} />
          <button type="button" className="tool-btn" onClick={clearAll}>
            Clear All
          </button>
        </div>
      </div>

      <ToolNotes
        title="Conventional Commit Format"
        intro="A message starts with one of these types. Text that already has a prefix, such as fix(api): or feat!:, keeps it."
        items={Object.entries(COMMIT_TYPES)}
      />
    </ToolPage>
  );
};

export default GitCommitGenerator;
