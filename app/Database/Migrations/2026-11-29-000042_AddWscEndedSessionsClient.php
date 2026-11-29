<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * SSO Phase C (customers continue with WorkSuite ID): which OneAuth client a back-channel logout came from,
 * so a customer logout token never ends staff sessions and a staff one never ends customer sessions.
 * `staff` or `customer`; rows written before this release have NULL and count as staff. Additive only.
 */
class AddWscEndedSessionsClient extends Migration
{
    public function up(): void
    {
        if (! $this->db->tableExists('wsc_ended_sessions') || $this->db->fieldExists('client', 'wsc_ended_sessions')) return;
        $this->forge->addColumn('wsc_ended_sessions', [
            'client' => ['type' => 'VARCHAR', 'constraint' => 16, 'null' => true, 'after' => 'user_id'],
        ]);
    }

    public function down(): void
    {
        if ($this->db->tableExists('wsc_ended_sessions') && $this->db->fieldExists('client', 'wsc_ended_sessions')) {
            $this->forge->dropColumn('wsc_ended_sessions', 'client');
        }
    }
}
