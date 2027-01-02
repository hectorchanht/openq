import { BottomSheet, Dialog } from "@dawn-studio/components/react";
import React from "react";

// The kit's Dialog (or BottomSheet, with `sheet`) whose body exists only while
// it is open, so every opening starts fresh. Focus starts on the element
// marked data-autofocus, else on the close button.
const AppDialog = ({ sheet = false, isOpen, onClose, title, children }) => {
  const Kit = sheet ? BottomSheet : Dialog;
  const ref = React.useRef(null);
  React.useEffect(() => {
    if (isOpen) ref.current?.querySelector("[data-autofocus]")?.focus();
  }, [isOpen]);
  return (
    <Kit ref={ref} open={isOpen} onClose={onClose} title={title}>
      {isOpen && children}
    </Kit>
  );
};

export default AppDialog;
