"""Service-role Supabase client used only on the backend."""

from supabase import Client, create_client

import config

#CONNECTS BACKEND TO OUR SUPABASE PROJECT

# Uses the service-role key; never expose this client or key to the mobile app.
supabase: Client = create_client(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY)
