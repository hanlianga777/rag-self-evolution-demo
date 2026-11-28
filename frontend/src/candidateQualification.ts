import { statusNames } from "./presentation/terms";
import { fmtEmpty } from "./presentation/format";

// Current API projects the reassessment into qualification. Older servers send both fields.
export const currentQualification = (result: any) =>
  result?.qualification_reassessment ?? result?.qualification;

export const formerQualification = (result: any) =>
  result?.old_qualification ?? (result?.qualification_reassessment ? result.qualification : undefined);

export const qualificationWord = (value: any) =>
  value?.qualified === true ? statusNames.qualified : value?.qualified === false ? statusNames.not_qualified : fmtEmpty();
