import { Avatar } from "@dawn-studio/components/react";
import React from "react";
import { avatarFor, pseudonym } from "../libs/helpers";

// An anonymous author's face: their animal, as a picture, on their colour.
const AuthorAvatar = ({ id, title }) => {
  const { emoji, color } = avatarFor(id);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><text x="16" y="22" font-size="17" text-anchor="middle">${emoji}</text></svg>`;
  return (
    <Avatar
      size="sm"
      name={pseudonym(id)}
      src={`data:image/svg+xml,${encodeURIComponent(svg)}`}
      title={title}
      style={{ background: `var(--chakra-colors-${color}-500)` }}
    />
  );
};

export default AuthorAvatar;
