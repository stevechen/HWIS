<script lang="ts">
	import { untrack } from 'svelte';
	import { setEslAuthContext, useEslQuery, type EslAuthScope } from '$lib/esl/auth.svelte';
	import { api } from '$convex/_generated/api';

	let {
		scope = 'staff',
		loaded = true,
		allowed = true,
		provideContext = true
	}: {
		scope?: EslAuthScope;
		loaded?: boolean;
		allowed?: boolean;
		provideContext?: boolean;
	} = $props();

	const initialScope = untrack(() => scope);
	if (untrack(() => provideContext)) {
		setEslAuthContext(initialScope, {
			get loaded() {
				return loaded;
			},
			get allowed() {
				return allowed;
			}
		});
	}

	const query = useEslQuery(api.esl.semesters.list, () => ({}), initialScope);
</script>

<div data-testid="result">{query.data ? query.data.length : 'skipped'}</div>
