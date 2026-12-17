import {
	createContext,
	createElement,
	useContext,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	type PropsWithChildren,
} from "react";

import { useAppSession } from "@/features/auth/AppSessionProvider";
import { PosSalespersonSession } from "@/features/pos/types";
import { FrappeClientError, postVunaMethod } from "@/services/frappeClient";

type SalespersonVerification = {
	display_name: string;
	expires_in: number;
	salesperson: string;
	token: string;
};

type SalespersonPinState = {
	error: string | null;
	isVerifying: boolean;
	session: PosSalespersonSession | null;
};

/** Owns the short-lived, server-issued salesperson PIN session for one POS workspace. */
function usePinState(scope?: string) {
	const { companyUrl, invalidateSession, sessionId } = useAppSession();
	const [state, setState] = useState<SalespersonPinState>({
		error: null,
		isVerifying: false,
		session: null,
	});

	const generation = useRef(0);
	useLayoutEffect(() => {
		return () => {
			generation.current += 1;
		};
	}, [scope, companyUrl, sessionId]);
	const [identity, setIdentity] = useState(scope);
	if (identity !== scope) {
		setIdentity(scope);
		setState({ error: null, isVerifying: false, session: null });
	}

	useEffect(() => {
		if (!state.session) return;
		const timeout = setTimeout(() => {
			setState((current) =>
				current.session?.token === state.session?.token
					? { ...current, session: null }
					: current
			);
		}, Math.max(state.session.expiresAt - Date.now(), 0));
		return () => clearTimeout(timeout);
	}, [state.session]);

	function lock() {
		generation.current += 1;
		setState((current) => ({
			...current,
			error: null,
			isVerifying: false,
			session: null,
		}));
	}

	async function verify(
		posProfile: string,
		salesperson: string,
		pin: string
	): Promise<boolean> {
		const attempt = ++generation.current;
		if (!companyUrl || !sessionId) {
			setState((current) => ({
				...current,
				error:
					"Your session is no longer available. Sign in again to continue.",
			}));
			return false;
		}
		setState((current) => ({ ...current, error: null, isVerifying: true }));
		try {
			const verification = await postVunaMethod<SalespersonVerification>(
				companyUrl,
				sessionId,
				"vunapos.api.pin.verify_salesperson",
				{
					pin,
					pos_profile: posProfile,
					salesperson,
				}
			);
			if (attempt !== generation.current) return false;
			setState({
				error: null,
				isVerifying: false,
				session: {
					displayName: verification.display_name || verification.salesperson,
					expiresAt: Date.now() + verification.expires_in * 1000,
					name: verification.salesperson,
					token: verification.token,
				},
			});
			return true;
		} catch (requestError) {
			if (attempt !== generation.current) return false;
			if (
				requestError instanceof FrappeClientError &&
				requestError.code === "session"
			) {
				void invalidateSession();
			}
			setState((current) => ({
				...current,
				error:
					requestError instanceof Error
						? requestError.message
						: "PIN verification failed.",
				isVerifying: false,
			}));
			return false;
		}
	}

	return {
		error: state.error,
		isVerifying: state.isVerifying,
		lock,
		session: state.session,
		verify,
	};
}

const PinContext = createContext<ReturnType<typeof usePinState> | null>(null);
export function ScopedPinProvider({
	scope,
	children,
}: PropsWithChildren<{ scope: string }>) {
	const pin = usePinState(scope);
	return createElement(PinContext.Provider, { value: pin }, children);
}
export function useSalespersonPin() {
	const shared = useContext(PinContext);
	const local = usePinState();
	return shared ?? local;
}
