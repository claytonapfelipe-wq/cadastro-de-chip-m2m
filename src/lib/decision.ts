export type Question = {
  title: string;
  detail: string;
  carrier: boolean;
  resolve: (yes: boolean) => void;
};
export function decide(title: string, detail: string, carrier = false) {
  return new Promise<boolean>((resolve) => {
    const event = new CustomEvent<Question>("carblock:decision", {
      cancelable: true,
      detail: { title, detail, carrier, resolve },
    });
    if (window.dispatchEvent(event)) resolve(false);
  });
}
