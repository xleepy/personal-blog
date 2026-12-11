import type { PropsWithChildren } from "react";
import { Code as BrightCode, type BrightProps } from "bright";
import theme from "./theme";

export type CodeProps = Partial<BrightProps> & PropsWithChildren;

export default function Code({ children, ...codeProps }: CodeProps) {
  return (
    <BrightCode {...codeProps} theme={theme}>
      {children}
    </BrightCode>
  );
}
