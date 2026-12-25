import { listGameTemplates, getGameTemplate } from '$convex/shared/games/registry';
import type { GameTemplateId } from '$convex/shared/games/types';

export { listGameTemplates, getGameTemplate };

export function getTemplateLabel(id: GameTemplateId): string {
	return getGameTemplate(id).name;
}
