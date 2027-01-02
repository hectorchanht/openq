import { createToaster } from '@dawn-studio/components/components';

// The app's one toaster: toast.success('Saved'), .warning(), .info().
// While a dialog is open it shows inside it, so the message stays readable.
const toast = createToaster({ timeout: 4000 });

export default toast;
