import { useState } from 'react';
import { toStatusView } from '../health/status.js';

export default function LoginScreen({ readiness, signingIn, error, onSignIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const view = toStatusView(readiness);

  return (
    <main className="login">
      <section className="login__card" aria-label="Sign in">
        <p className="login__eyebrow">Supply Chain Control Tower</p>
        <h1 className="login__title">Sign in</h1>
        <p className="login__hint">
          Shipment visibility, map operations and lifecycle control for your organization.
        </p>

        <form
          className="login__form"
          onSubmit={(event) => {
            event.preventDefault();
            onSignIn(email, password);
          }}
        >
          <label className="field">
            <span>Email</span>
            <input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>

          <label className="field">
            <span>Password</span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>

          <button type="submit" className="retry login__submit" disabled={signingIn}>
            {signingIn ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        <p className="login__status">
          <span className={`badge badge--${view.tone}`}>{view.label}</span>
        </p>
        <p className="login__hint">
          The operations workspace opens after sign-in with an organization membership.
        </p>
      </section>
    </main>
  );
}
