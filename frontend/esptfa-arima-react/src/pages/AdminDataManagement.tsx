import { useState, useEffect } from "react";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import {
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
} from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Plus, Pencil, Trash2, Search, Download, Upload, Database, RotateCcw, Save, ShieldAlert, History } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
    getAllSubjects,
    createSubject,
    updateSubject,
    deleteSubject,
    getAllSections,
    createSection,
    updateSection,
    deleteSection,
    getAllQuarters,
    createQuarter,
    updateQuarter,
    deleteQuarter,
    getAllTopics,
    createTopic,
    updateTopic,
    deleteTopic,
    getAllTeachers,
    createLocalBackup,
    listLocalBackups,
    restoreLocalBackup,
    deleteLocalBackup,
    importBackupFile,
    getExportBackupUrl,
} from "@/lib/api-admin";
import type { Subject, Section, Quarter, Topic, Teacher, LocalBackup } from "@/lib/api-admin";
import { toast } from "sonner";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";

export default function AdminDataManagement() {
    const [activeTab, setActiveTab] = useState("subjects");

    return (
        <div className="space-y-8 animate-in fade-in duration-500 container mx-auto py-8">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-extrabold tracking-tight text-foreground">Data Management</h1>
                    <p className="text-muted-foreground font-medium italic">Manage system-wide metadata and resources</p>
                </div>
            </div>

            <Tabs defaultValue="subjects" value={activeTab} onValueChange={setActiveTab} className="space-y-4">
                <TabsList className="bg-background border border-border/50 p-1 h-12 rounded-xl shadow-sm">
                    <TabsTrigger value="subjects" className="rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground transition-all">Subjects</TabsTrigger>
                    <TabsTrigger value="quarters" className="rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground transition-all">Quarters</TabsTrigger>
                    <TabsTrigger value="sections" className="rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground transition-all">Sections</TabsTrigger>
                    <TabsTrigger value="topics" className="rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground transition-all">Topics</TabsTrigger>
                    <TabsTrigger value="backup" className="rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground transition-all">Backup & Restore</TabsTrigger>
                </TabsList>

                <TabsContent value="subjects" className="space-y-4 focus-visible:outline-none focus-visible:ring-0">
                    <SubjectManager />
                </TabsContent>
                <TabsContent value="quarters" className="space-y-4 focus-visible:outline-none focus-visible:ring-0">
                    <QuarterManager />
                </TabsContent>
                <TabsContent value="sections" className="space-y-4 focus-visible:outline-none focus-visible:ring-0">
                    <SectionManager />
                </TabsContent>
                <TabsContent value="topics" className="space-y-4 focus-visible:outline-none focus-visible:ring-0">
                    <TopicManager />
                </TabsContent>
                <TabsContent value="backup" className="space-y-4 focus-visible:outline-none focus-visible:ring-0">
                    <BackupManager />
                </TabsContent>
            </Tabs>
        </div>
    );
}

const getErrorMessage = (error: any, defaultMsg: string) => {
    if (error.response?.data) {
        const data = error.response.data;
        if (typeof data === 'string') return data;
        if (typeof data === 'object') {
            return Object.entries(data)
                .map(([key, value]) => {
                    const prefix = (key !== 'detail' && key !== 'non_field_errors') ? `${key}: ` : '';
                    const message = Array.isArray(value) ? value.join(', ') : value;
                    return `${prefix}${message}`;
                })
                .join('; ');
        }
    }
    return error.message || defaultMsg;
};

// --- Specific Managers ---

function SubjectManager() {
    const [data, setData] = useState<Subject[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState("");
    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const [editingItem, setEditingItem] = useState<Subject | null>(null);
    const [formData, setFormData] = useState({ subject_name: "" });

    const fetchData = async () => {
        setLoading(true);
        try {
            const result = await getAllSubjects();
            setData(Array.isArray(result) ? result : result.results || []);
        } catch (error) {
            console.error("Error fetching subjects:", error);
            toast.error("Failed to fetch subjects");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    const filteredData = data.filter(item => 
        item.subject_name.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const handleSubmit = async () => {
        if (!formData.subject_name.trim()) return;
        
        try {
            if (editingItem) {
                await updateSubject(editingItem.subject_id, formData);
                toast.success("Subject updated successfully");
            } else {
                await createSubject(formData);
                toast.success("Subject created successfully");
            }
            setIsDialogOpen(false);
            setEditingItem(null);
            setFormData({ subject_name: "" });
            fetchData();
        } catch (error) {
            console.error("Error saving subject:", error);
            toast.error(getErrorMessage(error, "Failed to save subject"));
        }
    };

    const handleDelete = async (id: number) => {
        if (!confirm("Are you sure you want to delete this subject?")) return;
        try {
            await deleteSubject(id);
            toast.success("Subject deleted successfully");
            fetchData();
        } catch (error) {
            console.error("Error deleting subject:", error);
            toast.error("Failed to delete subject");
        }
    };

    const openCreateDialog = () => {
        setEditingItem(null);
        setFormData({ subject_name: "" });
        setIsDialogOpen(true);
    };

    const openEditDialog = (item: Subject) => {
        setEditingItem(item);
        setFormData({ subject_name: item.subject_name });
        setIsDialogOpen(true);
    };

    return (
        <Card className="border-none shadow-premium-sm">
            <CardHeader className="flex flex-row items-center justify-between">
                <div>
                    <CardTitle>Manage Subjects</CardTitle>
                    <CardDescription>Define the subjects available in the curriculum</CardDescription>
                </div>
                <Button onClick={openCreateDialog} className="shadow-premium-sm hover:shadow-premium-md transition-all hover:scale-105 rounded-xl">
                    <Plus className="mr-2 h-4 w-4" /> Add Subject
                </Button>
            </CardHeader>
            <CardContent>
                <div className="flex items-center mb-4">
                    <div className="relative w-full md:w-64">
                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            placeholder="Search subjects..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="pl-9 rounded-xl border-border/60 focus:border-primary"
                        />
                    </div>
                </div>

                <div className="rounded-xl border border-border/50 overflow-hidden">
                    <Table>
                        <TableHeader className="bg-muted/30">
                            <TableRow>
                                <TableHead>ID</TableHead>
                                <TableHead>Subject Name</TableHead>
                                <TableHead className="text-right">Actions</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading ? (
                                <TableRow>
                                    <TableCell colSpan={3} className="text-center py-8 text-muted-foreground">Loading...</TableCell>
                                </TableRow>
                            ) : filteredData.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={3} className="text-center py-8 text-muted-foreground">No subjects found.</TableCell>
                                </TableRow>
                            ) : (
                                filteredData.map((item) => (
                                    <TableRow key={item.subject_id} className="hover:bg-muted/20">
                                        <TableCell className="font-mono text-xs text-muted-foreground">#{item.subject_id}</TableCell>
                                        <TableCell className="font-medium">{item.subject_name}</TableCell>
                                        <TableCell className="text-right">
                                            <div className="flex justify-end gap-2">
                                                <Button variant="ghost" size="icon" onClick={() => openEditDialog(item)} className="h-8 w-8 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-lg">
                                                    <Pencil className="h-4 w-4" />
                                                </Button>
                                                <Button variant="ghost" size="icon" onClick={() => handleDelete(item.subject_id)} className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg">
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>
            </CardContent>

            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{editingItem ? 'Edit Subject' : 'Add New Subject'}</DialogTitle>
                        <DialogDescription>
                            {editingItem ? 'Update the subject details below.' : 'Enter the name of the new subject.'}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <Label htmlFor="name">Subject Name</Label>
                            <Input
                                id="name"
                                value={formData.subject_name}
                                onChange={(e) => setFormData({ ...formData, subject_name: e.target.value })}
                                placeholder="e.g. Mathematics"
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setIsDialogOpen(false)}>Cancel</Button>
                        <Button onClick={handleSubmit}>{editingItem ? 'Save Changes' : 'Create Subject'}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </Card>
    );
}

function SectionManager() {
    const [data, setData] = useState<Section[]>([]);
    const [teachers, setTeachers] = useState<Teacher[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState("");
    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const [editingItem, setEditingItem] = useState<Section | null>(null);
    const [formData, setFormData] = useState<Partial<Section>>({ section_name: "", adviser: null });

    const fetchData = async () => {
        setLoading(true);
        try {
            const [sectionsRes, teachersRes] = await Promise.all([
                getAllSections(),
                getAllTeachers()
            ]);
            setData(Array.isArray(sectionsRes) ? sectionsRes : sectionsRes.results || []);
            setTeachers(Array.isArray(teachersRes) ? teachersRes : teachersRes.results || []);
        } catch (error) {
            console.error("Error fetching section data:", error);
            toast.error("Failed to fetch sections or teachers");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    const filteredData = data.filter(item => 
        item.section_name.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const handleSubmit = async () => {
        if (!formData.section_name?.trim()) return;
        
        try {
            if (editingItem) {
                await updateSection(editingItem.section_id, formData);
                toast.success("Section updated successfully");
            } else {
                await createSection(formData);
                toast.success("Section created successfully");
            }
            setIsDialogOpen(false);
            setEditingItem(null);
            setFormData({ section_name: "", adviser: null });
            fetchData();
        } catch (error) {
            console.error("Error saving section:", error);
            toast.error(getErrorMessage(error, "Failed to save section"));
        }
    };

    const handleDelete = async (id: number) => {
        if (!confirm("Are you sure you want to delete this section?")) return;
        try {
            await deleteSection(id);
            toast.success("Section deleted successfully");
            fetchData();
        } catch (error) {
            console.error("Error deleting section:", error);
            toast.error("Failed to delete section");
        }
    };

    const openCreateDialog = () => {
        setEditingItem(null);
        setFormData({ section_name: "", adviser: null });
        setIsDialogOpen(true);
    };

    const openEditDialog = (item: Section) => {
        setEditingItem(item);
        setFormData({ 
            section_name: item.section_name, 
            adviser: item.adviser || null 
        });
        setIsDialogOpen(true);
    };

    const assignedAdviserIds = new Set(
        data
            .filter(s => s.adviser && (editingItem?.section_id !== s.section_id))
            .map(s => s.adviser)
    );

    const availableTeachers = teachers.filter(t => !assignedAdviserIds.has(t.user_id.id));

    return (
        <Card className="border-none shadow-premium-sm">
            <CardHeader className="flex flex-row items-center justify-between">
                <div>
                    <CardTitle>Manage Sections</CardTitle>
                    <CardDescription>Define the sections (classes) and assign advisers</CardDescription>
                </div>
                <Button onClick={openCreateDialog} className="shadow-premium-sm hover:shadow-premium-md transition-all hover:scale-105 rounded-xl">
                    <Plus className="mr-2 h-4 w-4" /> Add Section
                </Button>
            </CardHeader>
            <CardContent>
                <div className="flex items-center mb-4">
                    <div className="relative w-full md:w-64">
                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            placeholder="Search sections..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="pl-9 rounded-xl border-border/60 focus:border-primary"
                        />
                    </div>
                </div>

                <div className="rounded-xl border border-border/50 overflow-hidden">
                    <Table>
                        <TableHeader className="bg-muted/30">
                            <TableRow>
                                <TableHead>ID</TableHead>
                                <TableHead>Section Name</TableHead>
                                <TableHead>Adviser</TableHead>
                                <TableHead className="text-right">Actions</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading ? (
                                <TableRow>
                                    <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">Loading...</TableCell>
                                </TableRow>
                            ) : filteredData.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">No sections found.</TableCell>
                                </TableRow>
                            ) : (
                                filteredData.map((item) => (
                                    <TableRow key={item.section_id} className="hover:bg-muted/20">
                                        <TableCell className="font-mono text-xs text-muted-foreground">#{item.section_id}</TableCell>
                                        <TableCell className="font-medium">{item.section_name}</TableCell>
                                        <TableCell>
                                            <div className="flex items-center gap-2">
                                                <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center text-[10px] font-bold text-primary">
                                                    {item.adviser_details?.name?.charAt(0) || "?"}
                                                </div>
                                                <span className="text-sm">{item.adviser_details?.name || "No Adviser"}</span>
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <div className="flex justify-end gap-2">
                                                <Button variant="ghost" size="icon" onClick={() => openEditDialog(item)} className="h-8 w-8 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-lg">
                                                    <Pencil className="h-4 w-4" />
                                                </Button>
                                                <Button variant="ghost" size="icon" onClick={() => handleDelete(item.section_id)} className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg">
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>
            </CardContent>

            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{editingItem ? 'Edit Section' : 'Add New Section'}</DialogTitle>
                        <DialogDescription>
                            {editingItem ? 'Update the section details. Note: A teacher can only be assigned to one section as an adviser.' : 'Enter the details of the new section. Note: A teacher can only be assigned to one section as an adviser.'}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <Label htmlFor="name">Section Name</Label>
                            <Input
                                id="name"
                                value={formData.section_name}
                                onChange={(e) => setFormData({ ...formData, section_name: e.target.value })}
                                placeholder="e.g. Grade 10 - Emerald"
                            />
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="adviser">Adviser</Label>
                            <Select 
                                value={formData.adviser ? String(formData.adviser) : "none"} 
                                onValueChange={(value) => setFormData({ ...formData, adviser: value === "none" ? null : Number(value) })}
                            >
                                <SelectTrigger className="rounded-xl">
                                    <SelectValue placeholder="Select an adviser" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="none">No Adviser</SelectItem>
                                    {availableTeachers.map((t) => (
                                        <SelectItem key={t.id} value={String(t.user_id.id)}>
                                            {t.user_id.first_name} {t.user_id.last_name} ({t.user_id.username})
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <p className="text-[10px] text-muted-foreground px-1 italic">Only showing teachers not currently assigned to another section.</p>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setIsDialogOpen(false)} className="rounded-xl">Cancel</Button>
                        <Button onClick={handleSubmit} className="rounded-xl">
                            {editingItem ? 'Save Changes' : 'Create Section'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </Card>
    );
}

function QuarterManager() {
    const [data, setData] = useState<Quarter[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState("");
    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const [editingItem, setEditingItem] = useState<Quarter | null>(null);
    const [formData, setFormData] = useState({ quarter_name: "" });

    const fetchData = async () => {
        setLoading(true);
        try {
            const result = await getAllQuarters();
            setData(Array.isArray(result) ? result : result.results || []);
        } catch (error) {
            console.error("Error fetching quarters:", error);
            toast.error("Failed to fetch quarters");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    const filteredData = data.filter(item => 
        item.quarter_name.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const handleSubmit = async () => {
        if (!formData.quarter_name.trim()) return;
        
        try {
            if (editingItem) {
                await updateQuarter(editingItem.quarter_id, formData);
                toast.success("Quarter updated successfully");
            } else {
                await createQuarter(formData);
                toast.success("Quarter created successfully");
            }
            setIsDialogOpen(false);
            setEditingItem(null);
            setFormData({ quarter_name: "" });
            fetchData();
        } catch (error) {
            console.error("Error saving quarter:", error);
            toast.error(getErrorMessage(error, "Failed to save quarter"));
        }
    };

    const handleDelete = async (id: number) => {
        if (!confirm("Are you sure you want to delete this quarter?")) return;
        try {
            await deleteQuarter(id);
            toast.success("Quarter deleted successfully");
            fetchData();
        } catch (error) {
            console.error("Error deleting quarter:", error);
            toast.error("Failed to delete quarter");
        }
    };

    const openCreateDialog = () => {
        setEditingItem(null);
        setFormData({ quarter_name: "" });
        setIsDialogOpen(true);
    };

    const openEditDialog = (item: Quarter) => {
        setEditingItem(item);
        setFormData({ quarter_name: item.quarter_name });
        setIsDialogOpen(true);
    };

    return (
        <Card className="border-none shadow-premium-sm">
            <CardHeader className="flex flex-row items-center justify-between">
                <div>
                    <CardTitle>Manage Quarters</CardTitle>
                    <CardDescription>Define the academic quarters</CardDescription>
                </div>
                <Button onClick={openCreateDialog} className="shadow-premium-sm hover:shadow-premium-md transition-all hover:scale-105 rounded-xl">
                    <Plus className="mr-2 h-4 w-4" /> Add Quarter
                </Button>
            </CardHeader>
            <CardContent>
                <div className="flex items-center mb-4">
                    <div className="relative w-full md:w-64">
                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            placeholder="Search quarters..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="pl-9 rounded-xl border-border/60 focus:border-primary"
                        />
                    </div>
                </div>

                <div className="rounded-xl border border-border/50 overflow-hidden">
                    <Table>
                        <TableHeader className="bg-muted/30">
                            <TableRow>
                                <TableHead>ID</TableHead>
                                <TableHead>Quarter Name</TableHead>
                                <TableHead className="text-right">Actions</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading ? (
                                <TableRow>
                                    <TableCell colSpan={3} className="text-center py-8 text-muted-foreground">Loading...</TableCell>
                                </TableRow>
                            ) : filteredData.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={3} className="text-center py-8 text-muted-foreground">No quarters found.</TableCell>
                                </TableRow>
                            ) : (
                                filteredData.map((item) => (
                                    <TableRow key={item.quarter_id} className="hover:bg-muted/20">
                                        <TableCell className="font-mono text-xs text-muted-foreground">#{item.quarter_id}</TableCell>
                                        <TableCell className="font-medium">{item.quarter_name}</TableCell>
                                        <TableCell className="text-right">
                                            <div className="flex justify-end gap-2">
                                                <Button variant="ghost" size="icon" onClick={() => openEditDialog(item)} className="h-8 w-8 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-lg">
                                                    <Pencil className="h-4 w-4" />
                                                </Button>
                                                <Button variant="ghost" size="icon" onClick={() => handleDelete(item.quarter_id)} className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg">
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>
            </CardContent>

            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{editingItem ? 'Edit Quarter' : 'Add New Quarter'}</DialogTitle>
                        <DialogDescription>
                            {editingItem ? 'Update the quarter name below.' : 'Enter the name of the new quarter.'}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <Label htmlFor="name">Quarter Name</Label>
                            <Input
                                id="name"
                                value={formData.quarter_name}
                                onChange={(e) => setFormData({ ...formData, quarter_name: e.target.value })}
                                placeholder="e.g. First Quarter"
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setIsDialogOpen(false)}>Cancel</Button>
                        <Button onClick={handleSubmit}>{editingItem ? 'Save Changes' : 'Create Quarter'}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </Card>
    );
}

function TopicManager() {
    const [data, setData] = useState<Topic[]>([]);
    const [subjects, setSubjects] = useState<Subject[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState("");
    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const [editingItem, setEditingItem] = useState<Topic | null>(null);
    const [formData, setFormData] = useState<Partial<Topic>>({ topic_name: "", subject: undefined, max_score: 0, test_number: "" });

    const fetchData = async () => {
        setLoading(true);
        try {
            const [topicsRes, subjectsRes] = await Promise.all([
                getAllTopics(),
                getAllSubjects()
            ]);
            setData(Array.isArray(topicsRes) ? topicsRes : topicsRes.results || []);
            setSubjects(Array.isArray(subjectsRes) ? subjectsRes : subjectsRes.results || []);
        } catch (error) {
            console.error("Error fetching topics:", error);
            toast.error("Failed to fetch topics");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    const filteredData = data.filter(item => 
        item.topic_name.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const handleSubmit = async () => {
        if (!formData.topic_name?.trim()) return;
        if ((formData.max_score || 0) < 1) {
            toast.error("Max score must be at least 1");
            return;
        }
        
        try {
            if (editingItem) {
                await updateTopic(editingItem.topic_id, formData);
                toast.success("Topic updated successfully");
            } else {
                await createTopic(formData);
                toast.success("Topic created successfully");
            }
            setIsDialogOpen(false);
            setEditingItem(null);
            setFormData({ topic_name: "", subject: undefined, max_score: 0, test_number: "" });
            fetchData();
        } catch (error) {
            console.error("Error saving topic:", error);
            toast.error(getErrorMessage(error, "Failed to save topic"));
        }
    };

    const handleDelete = async (id: number) => {
        if (!confirm("Are you sure you want to delete this topic?")) return;
        try {
            await deleteTopic(id);
            toast.success("Topic deleted successfully");
            fetchData();
        } catch (error) {
            console.error("Error deleting topic:", error);
            toast.error("Failed to delete topic");
        }
    };

    const openCreateDialog = () => {
        setEditingItem(null);
        setFormData({ topic_name: "", subject: undefined, max_score: 0, test_number: "" });
        setIsDialogOpen(true);
    };

    const openEditDialog = (item: Topic) => {
        setEditingItem(item);
        setFormData({ 
            topic_name: item.topic_name, 
            subject: item.subject || undefined,
            max_score: item.max_score,
            test_number: item.test_number
        });
        setIsDialogOpen(true);
    };

    const getSubjectName = (id?: number) => {
        if (!id) return "-";
        return subjects.find(s => s.subject_id === id)?.subject_name || id;
    };

    return (
        <Card className="border-none shadow-premium-sm">
            <CardHeader className="flex flex-row items-center justify-between">
                <div>
                    <CardTitle>Manage Topics</CardTitle>
                    <CardDescription>Define the topics and their attributes</CardDescription>
                </div>
                <Button onClick={openCreateDialog} className="shadow-premium-sm hover:shadow-premium-md transition-all hover:scale-105 rounded-xl">
                    <Plus className="mr-2 h-4 w-4" /> Add Topic
                </Button>
            </CardHeader>
            <CardContent>
                <div className="flex items-center mb-4">
                    <div className="relative w-full md:w-64">
                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            placeholder="Search topics..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="pl-9 rounded-xl border-border/60 focus:border-primary"
                        />
                    </div>
                </div>

                <div className="rounded-xl border border-border/50 overflow-hidden">
                    <Table>
                        <TableHeader className="bg-muted/30">
                            <TableRow>
                                <TableHead>ID</TableHead>
                                <TableHead>Topic Name</TableHead>
                                <TableHead>Subject</TableHead>
                                <TableHead>Max Score</TableHead>
                                <TableHead>Test Number</TableHead> 
                                <TableHead className="text-right">Actions</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">Loading...</TableCell>
                                </TableRow>
                            ) : filteredData.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">No topics found.</TableCell>
                                </TableRow>
                            ) : (
                                filteredData.map((item) => (
                                    <TableRow key={item.topic_id} className="hover:bg-muted/20">
                                        <TableCell className="font-mono text-xs text-muted-foreground">#{item.topic_id}</TableCell>
                                        <TableCell className="font-medium">{item.topic_name}</TableCell>
                                        <TableCell>{getSubjectName(item.subject)}</TableCell>
                                        <TableCell>{item.max_score || "-"}</TableCell>
                                        <TableCell>{item.test_number || "-"}</TableCell>
                                        <TableCell className="text-right">
                                            <div className="flex justify-end gap-2">
                                                <Button variant="ghost" size="icon" onClick={() => openEditDialog(item)} className="h-8 w-8 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-lg">
                                                    <Pencil className="h-4 w-4" />
                                                </Button>
                                                <Button variant="ghost" size="icon" onClick={() => handleDelete(item.topic_id)} className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg">
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>
            </CardContent>

            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                <DialogContent className="sm:max-w-[500px]">
                    <DialogHeader>
                        <DialogTitle>{editingItem ? 'Edit Topic' : 'Add New Topic'}</DialogTitle>
                        <DialogDescription>
                            {editingItem ? 'Update the topic details below.' : 'Enter the details of the new topic.'}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <Label htmlFor="name">Topic Name</Label>
                            <Input
                                id="name"
                                value={formData.topic_name}
                                onChange={(e) => setFormData({ ...formData, topic_name: e.target.value })}
                                placeholder="e.g. Algebra Basics"
                            />
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="subject">Subject</Label>
                            <Select 
                                value={formData.subject ? String(formData.subject) : undefined} 
                                onValueChange={(value) => setFormData({ ...formData, subject: Number(value) })}
                            >
                                <SelectTrigger>
                                    <SelectValue placeholder="Select a subject" />
                                </SelectTrigger>
                                <SelectContent>
                                    {subjects.map((subject) => (
                                        <SelectItem key={subject.subject_id} value={String(subject.subject_id)}>
                                            {subject.subject_name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="grid gap-2">
                                <Label htmlFor="max_score">Max Score</Label>
                                <Input
                                    id="max_score"
                                    type="number"
                                    min={1}
                                    value={formData.max_score}
                                    onChange={(e) => setFormData({ ...formData, max_score: Number(e.target.value) })}
                                />
                            </div>
                            <div className="grid gap-2">
                                <Label htmlFor="test_number">Test Number</Label>
                                <Input
                                    id="test_number"
                                    value={formData.test_number}
                                    onChange={(e) => setFormData({ ...formData, test_number: e.target.value })}
                                    placeholder="e.g. 1"
                                />
                            </div>
                        </div>
                    </div>
                     <DialogFooter>
                        <Button variant="outline" onClick={() => setIsDialogOpen(false)}>Cancel</Button>
                        <Button onClick={handleSubmit}>{editingItem ? 'Save Changes' : 'Create Topic'}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </Card>
    );
}

function BackupManager() {
    const [backups, setBackups] = useState<LocalBackup[]>([]);
    const [loading, setLoading] = useState(true);
    const [newLabel, setNewLabel] = useState("");
    const [isSaving, setIsSaving] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [isConfirmOpen, setIsConfirmOpen] = useState(false);
    const [selectedBackup, setSelectedBackup] = useState<LocalBackup | null>(null);

    const fetchBackups = async () => {
        setLoading(true);
        try {
            const data = await listLocalBackups();
            setBackups(data);
        } catch (error) {
            console.error("Error listing backups:", error);
            toast.error("Failed to load saved database files.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchBackups();
    }, []);

    const handleCreateBackup = async () => {
        setIsSaving(true);
        try {
            await createLocalBackup(newLabel);
            toast.success("Restore point saved successfully on the server.");
            setNewLabel("");
            fetchBackups();
        } catch (error) {
            console.error("Error creating backup:", error);
            toast.error("Failed to save the restore point.");
        } finally {
            setIsSaving(false);
        }
    };

    const handleRestoreLocal = async (backup: LocalBackup) => {
        setSelectedBackup(backup);
        setIsConfirmOpen(true);
    };

    const confirmRestore = async () => {
        if (!selectedBackup) return;
        setIsConfirmOpen(false);
        const promise = restoreLocalBackup(selectedBackup.filename);
        toast.promise(promise, {
            loading: "Restoring database to selected version...",
            success: "Database restored successfully! Refreshing dashboard...",
            error: "Failed to restore database version."
        });

        try {
            await promise;
            setTimeout(() => {
                globalThis.location.reload();
            }, 1500);
        } catch (error) {
            console.error(error);
        }
    };

    const handleDeleteLocal = async (filename: string) => {
        if (!confirm("Are you sure you want to delete this saved backup? This cannot be undone.")) return;
        try {
            await deleteLocalBackup(filename);
            toast.success("Saved backup deleted successfully.");
            fetchBackups();
        } catch (error) {
            console.error("Error deleting backup:", error);
            toast.error("Failed to delete saved backup.");
        }
    };

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        if (!file.name.endsWith('.db')) {
            toast.error("Please upload a valid database file ending with .db");
            return;
        }

        if (!confirm("Warning: Uploading this file will completely replace your current system data (students, grades, subjects). Are you sure you want to continue?")) {
            e.target.value = "";
            return;
        }

        setIsUploading(true);
        try {
            await importBackupFile(file);
            toast.success("Database file uploaded and restored successfully! Reloading...");
            setTimeout(() => {
                globalThis.location.reload();
            }, 1500);
        } catch (error) {
            console.error("Error uploading file:", error);
            toast.error("Failed to load state from the uploaded file. Ensure it is a valid database backup file.");
        } finally {
            setIsUploading(false);
            e.target.value = "";
        }
    };

    const formatBytes = (bytes: number) => {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const dm = 2;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Left side: Back up / Restore Actions */}
            <div className="space-y-6 lg:col-span-1">
                <Card className="border-none shadow-premium-sm bg-gradient-to-br from-indigo-500/5 to-purple-500/5 border border-indigo-500/10">
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-indigo-900">
                            <Save className="h-5 w-5 text-indigo-600" />
                            Create a Restore Point
                        </CardTitle>
                        <CardDescription className="text-slate-600 text-xs">
                            Save a copy of your current system state so you can go back to it anytime.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="backup-label" className="text-xs font-bold text-slate-700">Restore Point Name</Label>
                            <Input
                                id="backup-label"
                                placeholder="e.g. Before Importing Students"
                                value={newLabel}
                                onChange={(e) => setNewLabel(e.target.value)}
                                className="rounded-xl border-slate-200 focus-visible:ring-indigo-500 bg-white"
                            />
                        </div>
                        <Button 
                            onClick={handleCreateBackup} 
                            disabled={isSaving} 
                            className="w-full bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-md transition-all flex items-center justify-center gap-2"
                        >
                            <Save className="h-4 w-4" />
                            {isSaving ? "Saving..." : "Save Current State"}
                        </Button>
                    </CardContent>
                </Card>

                <Card className="border-none shadow-premium-sm bg-gradient-to-br from-emerald-500/5 to-teal-500/5 border border-emerald-500/10">
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-emerald-900">
                            <Database className="h-5 w-5 text-emerald-600" />
                            Transfer Data
                        </CardTitle>
                        <CardDescription className="text-slate-600 text-xs">
                            Download a copy of the database to your computer, or upload a previously saved file.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="p-4 bg-white/60 backdrop-blur-sm rounded-2xl border border-emerald-100 flex flex-col gap-3">
                            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Save to computer</p>
                            <a 
                                href={getExportBackupUrl()} 
                                download
                                className="inline-flex h-11 items-center justify-center rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-md transition-all gap-2"
                            >
                                <Download className="h-4 w-4" />
                                Download Backup File (.db)
                            </a>
                        </div>

                        <div className="p-4 bg-white/60 backdrop-blur-sm rounded-2xl border border-emerald-100 flex flex-col gap-3">
                            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Load from computer</p>
                            <label className="relative flex h-11 items-center justify-center rounded-xl border border-dashed border-emerald-300 hover:bg-emerald-50 text-emerald-700 font-bold text-sm cursor-pointer transition-all gap-2 bg-white">
                                <Upload className="h-4 w-4" />
                                {isUploading ? "Uploading..." : "Upload & Restore File"}
                                <input 
                                    type="file" 
                                    accept=".db" 
                                    onChange={handleFileUpload} 
                                    className="hidden" 
                                    disabled={isUploading}
                                />
                            </label>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Right side: Local Saved Backups List */}
            <Card className="border-none shadow-premium-sm lg:col-span-2">
                <CardHeader>
                    <div className="flex items-center justify-between">
                        <div>
                            <CardTitle className="flex items-center gap-2 text-slate-800">
                                <History className="h-5 w-5 text-slate-500" />
                                Restore Points History
                            </CardTitle>
                            <CardDescription>
                                Go back in time to any version of the database saved on this server.
                            </CardDescription>
                        </div>
                        <Button variant="outline" size="icon" onClick={fetchBackups} className="rounded-xl border-slate-200">
                            <RotateCcw className="h-4 w-4" />
                        </Button>
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="rounded-xl border border-slate-100 overflow-hidden bg-slate-50/50">
                        <Table>
                            <TableHeader className="bg-slate-100/50">
                                <TableRow>
                                    <TableHead>Saved Date</TableHead>
                                    <TableHead>Label / Description</TableHead>
                                    <TableHead>File Size</TableHead>
                                    <TableHead className="text-right">Actions</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {loading ? (
                                    <TableRow>
                                        <TableCell colSpan={4} className="text-center py-8 text-slate-400 font-medium">Loading history...</TableCell>
                                    </TableRow>
                                ) : backups.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={4} className="text-center py-8 text-slate-400 font-medium">
                                            No restore points saved yet. Use the card on the left to save a version.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    backups.map((backup) => (
                                        <TableRow key={backup.filename} className="hover:bg-white/80 transition-colors">
                                            <TableCell className="font-semibold text-slate-700">{backup.created_at}</TableCell>
                                            <TableCell>
                                                <div className="flex flex-col">
                                                    <span className="font-bold text-slate-900">{backup.label}</span>
                                                    <span className="text-[10px] text-slate-400 font-mono tracking-tighter">{backup.filename}</span>
                                                </div>
                                            </TableCell>
                                            <TableCell className="text-slate-500 font-medium">{formatBytes(backup.size_bytes)}</TableCell>
                                            <TableCell className="text-right">
                                                <div className="flex justify-end gap-2">
                                                    <Button 
                                                        variant="ghost" 
                                                        size="sm" 
                                                        onClick={() => handleRestoreLocal(backup)}
                                                        className="text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 font-bold rounded-lg px-3"
                                                    >
                                                        Go Back to This Version
                                                    </Button>
                                                    <Button 
                                                        variant="ghost" 
                                                        size="icon" 
                                                        onClick={() => handleDeleteLocal(backup.filename)}
                                                        className="h-8 w-8 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </div>
                </CardContent>
            </Card>

            {/* Confirm Restore Dialog */}
            <Dialog open={isConfirmOpen} onOpenChange={setIsConfirmOpen}>
                <DialogContent className="rounded-2xl border-none shadow-2xl p-6">
                    <DialogHeader>
                        <div className="w-12 h-12 bg-rose-50 rounded-xl flex items-center justify-center mb-4 border border-rose-100">
                            <ShieldAlert className="h-6 w-6 text-rose-600" />
                        </div>
                        <DialogTitle className="text-xl font-black text-slate-900">Are you absolutely sure?</DialogTitle>
                        <DialogDescription className="text-slate-600 font-medium leading-relaxed pt-1">
                            Restoring will **completely erase** all current information (students, teachers, quarter metadata) and replace it with the data from the backup saved on **{selectedBackup?.created_at}**.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="mt-6 flex gap-2">
                        <Button variant="outline" onClick={() => setIsConfirmOpen(false)} className="rounded-xl font-bold">Cancel</Button>
                        <Button onClick={confirmRestore} className="bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold shadow-md transition-all">
                            Yes, Restore This Data
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
