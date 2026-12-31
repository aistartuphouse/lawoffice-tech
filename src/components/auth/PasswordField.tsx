"use client";

import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export function PasswordField({
  isNew,
  value,
  onChange,
}: {
  /** Choosing one, rather than signing in with it. */
  isNew: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="lot-auth-password">
      <label htmlFor="auth-password">
        {isNew ? "Password, at least 8 characters" : "Password"}
        <input
          id="auth-password"
          type={shown ? "text" : "password"}
          required
          minLength={isNew ? 8 : 1}
          autoComplete={isNew ? "new-password" : "current-password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="lot-input"
        />
      </label>
      <button
        type="button"
        onClick={() => setShown((prev) => !prev)}
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
      >
        {shown ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
      </button>
    </div>
  );
}
