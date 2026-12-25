import { t } from '../i18n.ts';

export const MODE: Record<string, string> = { sea: t('By sea'), land: t('Overland'), ice: t('Over ice'), river: t('By river'), air: t('By air') };

export const REGION: Record<string, string> = {
  arctic: t('Arctic'), antarctic: t('Antarctic'), 'north-america': t('North America'), 'south-america': t('South America'), africa: t('Africa'),
  europe: t('Europe'), asia: t('Asia'), oceania: t('Oceania'), atlantic: t('Atlantic'), pacific: t('Pacific'), 'indian-ocean': t('Indian Ocean'),
};
