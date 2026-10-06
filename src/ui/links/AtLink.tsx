import { Fragment } from 'react';
import { useApp } from '../../app/App';
import { parseMentions } from '../../model/marks';

/**
 * An @name, one look everywhere: ink text with a pen-drawn wave under it. A player's name opens
 * the profile, a subspace's asks whether to go in. `user`: it is surely a player (skip asking the
 * server). `nested`: inside another button (a row in a list), where a button can't go.
 */
export function AtLink(props: { name: string; user?: boolean; nested?: boolean; title?: string }) {
  const app = useApp();
  const open = (e: React.SyntheticEvent) => {
    // Inside a clickable row or bubble the link is its own control.
    e.stopPropagation();
    if (props.user) app.openProfile(props.name);
    else void app.openAt(props.name);
  };
  if (props.nested) {
    return (
      <span
        role="link"
        tabIndex={0}
        className="at-link"
        title={props.title}
        onClick={open}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            open(e);
          }
        }}
      >
        @{props.name}
      </span>
    );
  }
  return (
    <button type="button" className="at-link" title={props.title} onClick={open}>
      @{props.name}
    </button>
  );
}

/** Any text a player wrote, with its @names made into links (nothing else is touched). */
export function MentionText(props: { text: string; nested?: boolean }) {
  return (
    <>
      {parseMentions(props.text).map((m, i) => (m.kind === 'text' ? <Fragment key={i}>{m.text}</Fragment> : <AtLink key={i} name={m.name} nested={props.nested} />))}
    </>
  );
}
